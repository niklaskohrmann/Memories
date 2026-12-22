"""Unit and integration tests for scripts/build_places.py."""

from __future__ import annotations

from datetime import datetime
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

from scripts.build_places import (
    DEFAULT_CLUSTER_RADIUS_M,
    EXIF_IFD_GPS,
    EXIF_IFD_SUB,
    EXIF_TAG_DATETIME_ORIGINAL,
    GPS_TAG_LAT,
    GPS_TAG_LAT_REF,
    GPS_TAG_LNG,
    GPS_TAG_LNG_REF,
    PhotoMetadata,
    PhotoRecord,
    build_asset_url,
    build_output_filename,
    build_places_from_folder,
    cluster_photos,
    collect_image_files,
    dms_to_decimal,
    export_webp,
    haversine_distance_m,
    is_cover_filename,
    parse_exif_datetime,
    parse_metadata_from_exif,
    rational_to_float,
)

PILLOW_AVAILABLE = importlib.util.find_spec("PIL") is not None

LEIPZIG_LAT = 51.3397
LEIPZIG_LNG = 12.3731
NEAR_LEIPZIG_LAT = 51.3410
NEAR_LEIPZIG_LNG = 12.3745
PRAGUE_LAT = 50.0755
PRAGUE_LNG = 14.4378
DEFAULT_RADIUS_M = 500.0

EXPECTED_DEFAULT_RADIUS_M = 50_000.0
BERLIN_A_LAT = 52.46215
BERLIN_A_LNG = 13.545278
BERLIN_B_LAT = 52.447133
BERLIN_B_LNG = 13.372722
ISEO_LAT = 45.693569
ISEO_LNG = 10.09245
MILAN_LAT = 45.465631
MILAN_LNG = 9.190089
AMMERSEE_LAT = 47.975506
AMMERSEE_LNG = 10.958517
MUNICH_LAT = 48.132157
MUNICH_LNG = 11.548344
UNTRACKED_IMAGE_URL = "./assets/images/untracked.webp"


class _FakeExif:
    """Minimal stand-in for Pillow's Image.Exif interface."""

    def __init__(self, top: dict[int, object], ifds: dict[int, dict[int, object]]) -> None:
        self._top = top
        self._ifds = ifds

    def get(self, key: int, default: object = None) -> object:
        return self._top.get(key, default)

    def get_ifd(self, ifd_id: int) -> dict[int, object]:
        return self._ifds.get(ifd_id, {})


def _make_photo(
    rel_name: str,
    lat: float,
    lng: float,
    taken_at: datetime | None,
    is_cover: bool = False,
) -> PhotoRecord:
    rel_path = Path(rel_name)
    filename = build_output_filename(rel_path)
    return PhotoRecord(
        source_path=Path("raw_photos") / rel_path,
        relative_path=rel_path,
        output_filename=filename,
        output_url=build_asset_url(filename),
        lat=lat,
        lng=lng,
        taken_at=taken_at,
        is_cover=is_cover,
    )


class BuildPlacesLogicTests(unittest.TestCase):
    """Tests for pure EXIF parsing, filename generation, and clustering logic."""

    def test_rational_to_float_handles_valid_and_invalid_values(self) -> None:
        self.assertEqual(rational_to_float(12), 12.0)
        self.assertAlmostEqual(rational_to_float((3, 2)) or 0.0, 1.5)
        self.assertIsNone(rational_to_float((1, 0)))
        self.assertIsNone(rational_to_float(True))
        self.assertIsNone(rational_to_float("12.5"))
        self.assertIsNone(rational_to_float(float("nan")))

    def test_dms_to_decimal_applies_hemisphere_and_bounds(self) -> None:
        lat = dms_to_decimal((51, 20, 22.92), "N", frozenset({"N"}), frozenset({"S"}), 90.0)
        south = dms_to_decimal((33, 52, 0), "S", frozenset({"N"}), frozenset({"S"}), 90.0)
        west = dms_to_decimal((74, 0, 0), "W", frozenset({"E"}), frozenset({"W"}), 180.0)
        self.assertAlmostEqual(lat or 0.0, 51.3397, places=4)
        self.assertAlmostEqual(south or 0.0, -33.8667, places=4)
        self.assertAlmostEqual(west or 0.0, -74.0, places=4)

        self.assertIsNone(
            dms_to_decimal((51, 20, 0), "E", frozenset({"N"}), frozenset({"S"}), 90.0)
        )
        self.assertIsNone(
            dms_to_decimal((51, 60, 0), "N", frozenset({"N"}), frozenset({"S"}), 90.0)
        )
        self.assertIsNone(
            dms_to_decimal((91, 0, 0), "N", frozenset({"N"}), frozenset({"S"}), 90.0)
        )

    def test_parse_exif_datetime_and_metadata(self) -> None:
        self.assertEqual(
            parse_exif_datetime("2024:07:20 14:35:10"),
            datetime(2024, 7, 20, 14, 35, 10),
        )
        self.assertEqual(
            parse_exif_datetime(b"2025:04:12 09:00:00"),
            datetime(2025, 4, 12, 9, 0, 0),
        )
        self.assertIsNone(parse_exif_datetime("0000:00:00 00:00:00"))
        self.assertIsNone(parse_exif_datetime(12345))

        exif = _FakeExif(
            top={},
            ifds={
                EXIF_IFD_GPS: {
                    GPS_TAG_LAT_REF: "N",
                    GPS_TAG_LAT: (51, 20, 22.92),
                    GPS_TAG_LNG_REF: "E",
                    GPS_TAG_LNG: (12, 22, 23.16),
                },
                EXIF_IFD_SUB: {
                    EXIF_TAG_DATETIME_ORIGINAL: "2024:07:20 14:35:10",
                },
            },
        )
        metadata = parse_metadata_from_exif(exif)
        assert metadata is not None
        self.assertAlmostEqual(metadata.lat, 51.3397, places=4)
        self.assertAlmostEqual(metadata.lng, 12.3731, places=4)
        self.assertEqual(metadata.taken_at, datetime(2024, 7, 20, 14, 35, 10))

        zero_exif = _FakeExif(
            top={},
            ifds={
                EXIF_IFD_GPS: {
                    GPS_TAG_LAT_REF: "N",
                    GPS_TAG_LAT: (0, 0, 0),
                    GPS_TAG_LNG_REF: "E",
                    GPS_TAG_LNG: (0, 0, 0),
                },
            },
        )
        self.assertIsNone(parse_metadata_from_exif(zero_exif))

    def test_filename_slug_and_cover_detection(self) -> None:
        self.assertTrue(is_cover_filename("Strand_cover"))
        self.assertTrue(is_cover_filename("cover-prag"))
        self.assertFalse(is_cover_filename("discovery"))

        first = build_output_filename(Path("Urlaub/Café am Meer.HEIC"))
        second = build_output_filename(Path("Andere/Café am Meer.HEIC"))
        self.assertTrue(first.startswith("cafe-am-meer-"))
        self.assertTrue(first.endswith(".webp"))
        self.assertNotEqual(first, second)

    def test_haversine_distance_and_clustering(self) -> None:
        self.assertEqual(
            haversine_distance_m(LEIPZIG_LAT, LEIPZIG_LNG, LEIPZIG_LAT, LEIPZIG_LNG),
            0.0,
        )
        one_deg_lat = haversine_distance_m(0.0, 0.0, 1.0, 0.0)
        self.assertTrue(110_000.0 < one_deg_lat < 112_500.0)
        antimeridian = haversine_distance_m(0.0, 179.9, 0.0, -179.9)
        self.assertTrue(20_000.0 < antimeridian < 25_000.0)

        photos = [
            _make_photo("b.jpg", NEAR_LEIPZIG_LAT, NEAR_LEIPZIG_LNG, datetime(2024, 5, 2)),
            _make_photo("a.jpg", LEIPZIG_LAT, LEIPZIG_LNG, datetime(2024, 5, 1)),
            _make_photo("prag.heic", PRAGUE_LAT, PRAGUE_LNG, datetime(2025, 4, 12)),
        ]
        clusters = cluster_photos(photos, radius_m=DEFAULT_RADIUS_M)
        self.assertEqual(len(clusters), 2)
        self.assertEqual(len(clusters[0].photos), 2)
        self.assertEqual(clusters[0].photos[0].relative_path.name, "a.jpg")
        self.assertEqual(len(clusters[1].photos), 1)

        with self.assertRaises(ValueError):
            cluster_photos(photos, radius_m=0.0)

    def test_default_cluster_radius_is_50_km(self) -> None:
        self.assertEqual(DEFAULT_CLUSTER_RADIUS_M, EXPECTED_DEFAULT_RADIUS_M)

        photos = [
            _make_photo("iseo.jpg", ISEO_LAT, ISEO_LNG, datetime(2026, 9, 16)),
            _make_photo("milan.jpg", MILAN_LAT, MILAN_LNG, datetime(2026, 9, 18)),
            _make_photo("ammersee.jpg", AMMERSEE_LAT, AMMERSEE_LNG, datetime(2026, 9, 21)),
            _make_photo("munich.jpg", MUNICH_LAT, MUNICH_LNG, datetime(2026, 9, 22)),
        ]
        clusters = cluster_photos(photos)
        self.assertEqual(len(clusters), 3)
        self.assertEqual([len(cluster.photos) for cluster in clusters], [1, 1, 2])


class BuildPlacesIntegrationTests(unittest.TestCase):
    """Integration tests using temporary directories and mocked image I/O."""

    def test_collect_ignores_hidden_and_unsupported_files(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            raw_dir = Path(tmp) / "raw_photos"
            nested = raw_dir / "trip"
            nested.mkdir(parents=True)
            (raw_dir / "one.JPG").write_bytes(b"a")
            (nested / "two.heic").write_bytes(b"b")
            (raw_dir / "._hidden.jpg").write_bytes(b"c")
            (raw_dir / "notes.txt").write_text("skip", encoding="utf-8")

            found = [p.relative_to(raw_dir).as_posix() for p in collect_image_files(raw_dir)]
            self.assertEqual(found, ["one.JPG", "trip/two.heic"])

    def test_build_preserves_manual_edits_honors_cover_and_supports_dry_run(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            raw_dir = base / "raw_photos"
            images_dir = base / "public" / "assets" / "images"
            places_path = base / "public" / "data" / "places.json"
            raw_dir.mkdir(parents=True)
            places_path.parent.mkdir(parents=True)

            first = raw_dir / "cafe_1.jpg"
            cover = raw_dir / "cafe_cover.heic"
            no_gps = raw_dir / "indoor.jpg"
            broken = raw_dir / "broken.jpg"
            for file_path in (first, cover, no_gps, broken):
                file_path.write_bytes(b"dummy")

            first_url = build_asset_url(build_output_filename(Path("cafe_1.jpg")))
            cover_url = build_asset_url(build_output_filename(Path("cafe_cover.heic")))
            existing = [
                {
                    "id": "lieblingscafe",
                    "title": "Unser Lieblingscafé",
                    "lat": LEIPZIG_LAT,
                    "lng": LEIPZIG_LNG,
                    "description": "Manueller Text bleibt erhalten.",
                    "date": "2023-05-14",
                    "image": first_url,
                    "images": [first_url],
                },
                {
                    "id": "manual-only",
                    "title": "Ohne Foto",
                    "lat": PRAGUE_LAT,
                    "lng": PRAGUE_LNG,
                    "description": "Bleibt erhalten.",
                    "date": "",
                    "image": "",
                    "images": [],
                },
            ]
            places_path.write_text(json.dumps(existing), encoding="utf-8")

            metadata_map: dict[Path, PhotoMetadata | None] = {
                first: PhotoMetadata(LEIPZIG_LAT, LEIPZIG_LNG, datetime(2023, 5, 14)),
                cover: PhotoMetadata(NEAR_LEIPZIG_LAT, NEAR_LEIPZIG_LNG, datetime(2023, 5, 15)),
                no_gps: None,
            }

            def fake_reader(path: Path) -> PhotoMetadata | None:
                if path == broken:
                    raise OSError("corrupt file")
                return metadata_map[path]

            exported: list[Path] = []

            def fake_exporter(_src: Path, dst: Path, _max_side: int, _q: int) -> None:
                exported.append(dst)

            dry_summary = build_places_from_folder(
                raw_dir=raw_dir,
                images_dir=images_dir,
                places_path=places_path,
                dry_run=True,
                metadata_reader=fake_reader,
                image_exporter=fake_exporter,
            )
            self.assertEqual(dry_summary.exported_count, 0)
            self.assertEqual(dry_summary.absorbed_count, 0)
            self.assertEqual(dry_summary.missing_gps, ("indoor.jpg",))
            self.assertEqual(dry_summary.failed_files, ("broken.jpg",))
            self.assertFalse(images_dir.exists())

            summary = build_places_from_folder(
                raw_dir=raw_dir,
                images_dir=images_dir,
                places_path=places_path,
                dry_run=False,
                metadata_reader=fake_reader,
                image_exporter=fake_exporter,
            )
            self.assertEqual(summary.scanned_count, 4)
            self.assertEqual(summary.gps_count, 2)
            self.assertEqual(summary.cluster_count, 1)
            self.assertEqual(summary.preserved_count, 1)
            self.assertEqual(summary.absorbed_count, 0)
            self.assertEqual(summary.exported_count, 2)
            self.assertEqual(len(exported), 2)

            result = json.loads(places_path.read_text(encoding="utf-8"))
            self.assertEqual(len(result), 2)
            self.assertEqual(result[0]["id"], "lieblingscafe")
            self.assertEqual(result[0]["title"], "Unser Lieblingscafé")
            self.assertEqual(result[0]["description"], "Manueller Text bleibt erhalten.")
            self.assertEqual(result[0]["image"], cover_url)
            self.assertEqual(result[0]["images"], [cover_url, first_url])
            self.assertEqual(result[1]["id"], "manual-only")

    def test_merge_absorbs_previously_separate_entries_without_duplicates(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            raw_dir = base / "raw_photos"
            images_dir = base / "public" / "assets" / "images"
            places_path = base / "public" / "data" / "places.json"
            raw_dir.mkdir(parents=True)
            places_path.parent.mkdir(parents=True)

            photo_a = raw_dir / "berlin_1.jpg"
            photo_b = raw_dir / "berlin_2.jpg"
            for file_path in (photo_a, photo_b):
                file_path.write_bytes(b"dummy")

            url_a = build_asset_url(build_output_filename(Path("berlin_1.jpg")))
            url_b = build_asset_url(build_output_filename(Path("berlin_2.jpg")))
            existing = [
                {
                    "id": "old-a",
                    "title": "Berlin Trip",
                    "lat": BERLIN_A_LAT,
                    "lng": BERLIN_A_LNG,
                    "description": "Erster Spot.",
                    "date": "2025-08-22",
                    "image": url_a,
                    "images": [url_a],
                },
                {
                    "id": "old-b",
                    "title": "Ort 4 (2025-08-23)",
                    "lat": BERLIN_B_LAT,
                    "lng": BERLIN_B_LNG,
                    "description": "Wird zusammengelegt.",
                    "date": "2025-08-23",
                    "image": url_b,
                    "images": [url_b],
                },
                {
                    "id": "manual-only",
                    "title": "Ohne Foto",
                    "lat": PRAGUE_LAT,
                    "lng": PRAGUE_LNG,
                    "description": "Bleibt erhalten.",
                    "date": "",
                    "image": "",
                    "images": [],
                },
                {
                    "id": "external-kept",
                    "title": "Sonderfoto",
                    "lat": LEIPZIG_LAT,
                    "lng": LEIPZIG_LNG,
                    "description": "Foto nicht in raw_photos.",
                    "date": "",
                    "image": UNTRACKED_IMAGE_URL,
                    "images": [UNTRACKED_IMAGE_URL],
                },
            ]
            places_path.write_text(json.dumps(existing), encoding="utf-8")

            metadata_map = {
                photo_a: PhotoMetadata(BERLIN_A_LAT, BERLIN_A_LNG, datetime(2025, 8, 22)),
                photo_b: PhotoMetadata(BERLIN_B_LAT, BERLIN_B_LNG, datetime(2025, 8, 23)),
            }
            exported: list[Path] = []

            summary = build_places_from_folder(
                raw_dir=raw_dir,
                images_dir=images_dir,
                places_path=places_path,
                dry_run=False,
                metadata_reader=lambda path: metadata_map[path],
                image_exporter=lambda _src, dst, _max_side, _q: exported.append(dst),
            )

            self.assertEqual(summary.scanned_count, 2)
            self.assertEqual(summary.gps_count, 2)
            self.assertEqual(summary.cluster_count, 1)
            self.assertEqual(summary.absorbed_count, 1)
            self.assertEqual(summary.preserved_count, 2)
            self.assertEqual(summary.exported_count, 2)
            self.assertEqual(len(exported), 2)

            result = json.loads(places_path.read_text(encoding="utf-8"))
            self.assertEqual(
                [entry["id"] for entry in result],
                ["old-a", "manual-only", "external-kept"],
            )
            self.assertEqual(result[0]["title"], "Berlin Trip")
            self.assertEqual(result[0]["image"], url_a)
            self.assertEqual(result[0]["images"], [url_a, url_b])

    @unittest.skipUnless(PILLOW_AVAILABLE, "Pillow is not installed")
    def test_export_webp_resizes_and_creates_webp(self) -> None:
        from PIL import Image

        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            source = base / "big.jpg"
            target = base / "out" / "big.webp"

            Image.new("RGB", (2000, 1000), color=(158, 71, 49)).save(source, format="JPEG")
            export_webp(source, target, max_side_px=800, quality=80)

            self.assertTrue(target.exists())
            with Image.open(target) as exported_image:
                self.assertEqual(exported_image.format, "WEBP")
                self.assertEqual(exported_image.size, (800, 400))
                self.assertEqual(len(exported_image.getexif()), 0)


if __name__ == "__main__":
    unittest.main()