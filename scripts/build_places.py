"""Build web-ready gallery images and public/data/places.json from raw photos.

Scans a local folder of JPEG/HEIC originals (outside public/), extracts EXIF GPS
coordinates and timestamps, clusters nearby photos by Haversine distance, exports
EXIF-stripped WebP files, and merges results into places.json while preserving
manually edited titles, descriptions, dates, and preview choices.
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass
from datetime import datetime
import hashlib
import json
import logging
import math
from pathlib import Path
import re
import sys
from typing import Any, Callable
import unicodedata

LOGGER = logging.getLogger("build_places")

DEFAULT_RAW_DIR = Path("raw_photos")
DEFAULT_IMAGES_DIR = Path("public/assets/images")
DEFAULT_PLACES_JSON = Path("public/data/places.json")
PUBLIC_IMAGE_URL_PREFIX = "./assets/images/"

SUPPORTED_EXTENSIONS = frozenset({".jpg", ".jpeg", ".heic", ".heif"})
HEIC_EXTENSIONS = frozenset({".heic", ".heif"})
WEBP_EXTENSION = ".webp"
HIDDEN_FILE_PREFIX = "."

DEFAULT_CLUSTER_RADIUS_M = 50_000.0
DEFAULT_MAX_IMAGE_SIDE_PX = 1600
DEFAULT_WEBP_QUALITY = 82
DEFAULT_COORD_DECIMALS = 6
MIN_WEBP_QUALITY = 1
MAX_WEBP_QUALITY = 100
MIN_COORD_DECIMALS = 0
MAX_COORD_DECIMALS = 8
WEBP_SAVE_METHOD = 4

EARTH_RADIUS_M = 6_371_000.0
MIN_LATITUDE = -90.0
MAX_LATITUDE = 90.0
MIN_LONGITUDE = -180.0
MAX_LONGITUDE = 180.0
MINUTES_PER_DEGREE = 60.0
SECONDS_PER_DEGREE = 3600.0
ZERO_COORD_EPSILON = 1e-9
DMS_COMPONENT_COUNT = 3

EXIF_IFD_SUB = 0x8769
EXIF_IFD_GPS = 0x8825
EXIF_TAG_DATETIME = 0x0132
EXIF_TAG_DATETIME_ORIGINAL = 0x9003
EXIF_TAG_DATETIME_DIGITIZED = 0x9004
GPS_TAG_LAT_REF = 1
GPS_TAG_LAT = 2
GPS_TAG_LNG_REF = 3
GPS_TAG_LNG = 4
EXIF_DATETIME_FORMAT = "%Y:%m:%d %H:%M:%S"
EXIF_DATETIME_LENGTH = 19
ISO_DATE_FORMAT = "%Y-%m-%d"

LAT_POSITIVE_REFS = frozenset({"N"})
LAT_NEGATIVE_REFS = frozenset({"S"})
LNG_POSITIVE_REFS = frozenset({"E"})
LNG_NEGATIVE_REFS = frozenset({"W"})

IMAGE_HASH_LENGTH = 8
CLUSTER_HASH_LENGTH = 6
MAX_SLUG_LENGTH = 40
DEFAULT_SLUG = "photo"
UNDATED_ID_PART = "undated"
CLUSTER_ID_PREFIX = "place"
ALPHA_MODES = frozenset({"RGBA", "LA"})
PALETTE_MODE = "P"
RGB_MODE = "RGB"
RGBA_MODE = "RGBA"
TRANSPARENCY_INFO_KEY = "transparency"
DEFAULT_TITLE_PREFIX = "Ort"
DEFAULT_PLACE_DESCRIPTION = (
    "Noch ohne Beschreibung — hier kannst du eure Erinnerung eintragen."
)

UMLAUT_REPLACEMENTS: dict[str, str] = {
    "ä": "ae",
    "ö": "oe",
    "ü": "ue",
    "ß": "ss",
}
NON_SLUG_PATTERN = re.compile(r"[^a-z0-9-]+")
MULTI_HYPHEN_PATTERN = re.compile(r"-+")
VALID_ID_PATTERN = re.compile(r"^[a-z0-9-]+$", re.IGNORECASE)
COVER_MARKER_PATTERN = re.compile(r"(?:^|[_-])cover(?:$|[_-])", re.IGNORECASE)


@dataclass(frozen=True)
class PhotoMetadata:
    """Extracted EXIF location and capture timestamp for one photo."""

    lat: float
    lng: float
    taken_at: datetime | None


@dataclass(frozen=True)
class PhotoRecord:
    """Normalized record representing a GPS-tagged photo ready for clustering."""

    source_path: Path
    relative_path: Path
    output_filename: str
    output_url: str
    lat: float
    lng: float
    taken_at: datetime | None
    is_cover: bool


@dataclass
class PhotoCluster:
    """Group of geographically close photos sharing a single map pin."""

    photos: list[PhotoRecord]

    @property
    def lat(self) -> float:
        """Mean latitude across all photos in this cluster."""
        return sum(photo.lat for photo in self.photos) / len(self.photos)

    @property
    def lng(self) -> float:
        """Mean longitude across all photos in this cluster."""
        return sum(photo.lng for photo in self.photos) / len(self.photos)


@dataclass(frozen=True)
class MergeResult:
    """Result of merging newly clustered photos with existing places.json entries."""

    entries: list[dict[str, Any]]
    preserved_count: int
    absorbed_count: int


@dataclass(frozen=True)
class BuildSummary:
    """Execution statistics returned after building places.json."""

    scanned_count: int
    gps_count: int
    missing_gps: tuple[str, ...]
    failed_files: tuple[str, ...]
    cluster_count: int
    preserved_count: int
    exported_count: int
    absorbed_count: int = 0


def configure_logging() -> None:
    """Configure concise console logging for CLI runs."""
    logging.basicConfig(
        level=logging.INFO,
        format="%(levelname)s [%(name)s] %(message)s",
    )


def validate_options(
    radius_m: float,
    max_size: int,
    quality: int,
    coord_decimals: int,
) -> None:
    """Validate numeric CLI options before touching the filesystem."""
    if not math.isfinite(radius_m) or radius_m <= 0:
        raise ValueError("Cluster radius must be a finite number greater than 0.")
    if isinstance(max_size, bool) or not isinstance(max_size, int) or max_size <= 0:
        raise ValueError("Max image side length must be a positive integer.")
    if (
        isinstance(quality, bool)
        or not isinstance(quality, int)
        or not (MIN_WEBP_QUALITY <= quality <= MAX_WEBP_QUALITY)
    ):
        raise ValueError(
            f"WebP quality must be between {MIN_WEBP_QUALITY} and {MAX_WEBP_QUALITY}."
        )
    if (
        isinstance(coord_decimals, bool)
        or not isinstance(coord_decimals, int)
        or not (MIN_COORD_DECIMALS <= coord_decimals <= MAX_COORD_DECIMALS)
    ):
        raise ValueError(
            f"Coordinate decimals must be between {MIN_COORD_DECIMALS} "
            f"and {MAX_COORD_DECIMALS}."
        )


def build_safe_slug(stem: str) -> str:
    """Convert a raw filename stem into a lowercase ASCII URL-safe slug."""
    normalized = stem.lower()
    for source_char, replacement in UMLAUT_REPLACEMENTS.items():
        normalized = normalized.replace(source_char, replacement)

    ascii_text = (
        unicodedata.normalize("NFKD", normalized)
        .encode("ascii", "ignore")
        .decode("ascii")
    )
    slug = NON_SLUG_PATTERN.sub("-", ascii_text)
    slug = MULTI_HYPHEN_PATTERN.sub("-", slug).strip("-")
    slug = slug[:MAX_SLUG_LENGTH].rstrip("-")
    return slug or DEFAULT_SLUG


def is_cover_filename(stem: str) -> bool:
    """Return True if the filename stem marks this photo as a cover image."""
    return bool(COVER_MARKER_PATTERN.search(stem))


def build_output_filename(relative_path: Path) -> str:
    """Build a deterministic lowercase WebP filename from a relative source path."""
    posix_key = relative_path.as_posix()
    digest = hashlib.sha256(posix_key.encode("utf-8")).hexdigest()[:IMAGE_HASH_LENGTH]
    slug = build_safe_slug(relative_path.stem)
    return f"{slug}-{digest}{WEBP_EXTENSION}"


def build_asset_url(filename: str) -> str:
    """Build the relative web URL stored in public/data/places.json."""
    return f"{PUBLIC_IMAGE_URL_PREFIX}{filename}"


def rational_to_float(value: Any) -> float | None:
    """Convert EXIF rational, tuple, or numeric values to a finite float."""
    if value is None or isinstance(value, (bool, str, bytes)):
        return None
    if isinstance(value, (int, float)):
        result = float(value)
        return result if math.isfinite(result) else None
    if isinstance(value, tuple) and len(value) == 2:
        numerator, denominator = value
        if (
            isinstance(numerator, bool)
            or isinstance(denominator, bool)
            or not isinstance(numerator, (int, float))
            or not isinstance(denominator, (int, float))
            or denominator == 0
        ):
            return None
        result = float(numerator) / float(denominator)
        return result if math.isfinite(result) else None

    try:
        result = float(value)
    except (TypeError, ValueError, ZeroDivisionError):
        return None
    return result if math.isfinite(result) else None


def _normalize_ref(ref: Any) -> str | None:
    """Normalize an EXIF cardinal reference (N/S/E/W) to uppercase ASCII."""
    if isinstance(ref, bytes):
        try:
            ref = ref.decode("ascii")
        except UnicodeDecodeError:
            return None
    if not isinstance(ref, str):
        return None
    cleaned = ref.strip().upper()
    return cleaned or None


def dms_to_decimal(
    values: Any,
    ref: Any,
    positive_refs: frozenset[str],
    negative_refs: frozenset[str],
    max_abs: float,
) -> float | None:
    """Convert EXIF degrees/minutes/seconds to signed decimal degrees."""
    if not isinstance(values, (tuple, list)) or len(values) != DMS_COMPONENT_COUNT:
        return None

    clean_ref = _normalize_ref(ref)
    if clean_ref not in positive_refs and clean_ref not in negative_refs:
        return None

    degrees = rational_to_float(values[0])
    minutes = rational_to_float(values[1])
    seconds = rational_to_float(values[2])
    if degrees is None or minutes is None or seconds is None:
        return None

    if (
        degrees < 0
        or minutes < 0
        or seconds < 0
        or minutes >= MINUTES_PER_DEGREE
        or seconds >= MINUTES_PER_DEGREE
    ):
        return None

    decimal = (
        degrees
        + minutes / MINUTES_PER_DEGREE
        + seconds / SECONDS_PER_DEGREE
    )
    if clean_ref in negative_refs:
        decimal = -decimal

    if not math.isfinite(decimal) or abs(decimal) > max_abs:
        return None
    return decimal


def parse_exif_datetime(raw_value: Any) -> datetime | None:
    """Parse an EXIF timestamp string ('YYYY:MM:DD HH:MM:SS') safely."""
    if isinstance(raw_value, bytes):
        raw_value = raw_value.decode("utf-8", errors="ignore")
    if not isinstance(raw_value, str):
        return None

    cleaned = raw_value.strip()
    if len(cleaned) < EXIF_DATETIME_LENGTH:
        return None

    try:
        return datetime.strptime(cleaned[:EXIF_DATETIME_LENGTH], EXIF_DATETIME_FORMAT)
    except ValueError:
        return None


def _safe_get_ifd(exif: Any, ifd_id: int) -> dict[Any, Any]:
    """Read an EXIF sub-IFD dictionary safely across Pillow versions."""
    if exif is None or not hasattr(exif, "get_ifd"):
        return {}
    try:
        ifd_data = exif.get_ifd(ifd_id)
    except (KeyError, ValueError, TypeError, AttributeError):
        return {}
    return dict(ifd_data) if isinstance(ifd_data, dict) else {}


def parse_metadata_from_exif(exif: Any) -> PhotoMetadata | None:
    """Extract validated GPS coordinates and optional date from a Pillow Exif object."""
    if exif is None:
        return None

    gps_ifd = _safe_get_ifd(exif, EXIF_IFD_GPS)
    lat = dms_to_decimal(
        gps_ifd.get(GPS_TAG_LAT),
        gps_ifd.get(GPS_TAG_LAT_REF),
        LAT_POSITIVE_REFS,
        LAT_NEGATIVE_REFS,
        MAX_LATITUDE,
    )
    lng = dms_to_decimal(
        gps_ifd.get(GPS_TAG_LNG),
        gps_ifd.get(GPS_TAG_LNG_REF),
        LNG_POSITIVE_REFS,
        LNG_NEGATIVE_REFS,
        MAX_LONGITUDE,
    )
    if lat is None or lng is None:
        return None
    if abs(lat) < ZERO_COORD_EPSILON and abs(lng) < ZERO_COORD_EPSILON:
        return None

    exif_sub_ifd = _safe_get_ifd(exif, EXIF_IFD_SUB)
    raw_datetime = (
        exif_sub_ifd.get(EXIF_TAG_DATETIME_ORIGINAL)
        or exif_sub_ifd.get(EXIF_TAG_DATETIME_DIGITIZED)
        or (exif.get(EXIF_TAG_DATETIME) if hasattr(exif, "get") else None)
    )
    taken_at = parse_exif_datetime(raw_datetime)
    return PhotoMetadata(lat=lat, lng=lng, taken_at=taken_at)


def haversine_distance_m(
    lat1: float,
    lng1: float,
    lat2: float,
    lng2: float,
) -> float:
    """Compute great-circle distance in meters between two WGS84 coordinates."""
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    delta_phi = math.radians(lat2 - lat1)
    delta_lambda = math.radians(lng2 - lng1)

    sin_half_phi = math.sin(delta_phi / 2.0)
    sin_half_lambda = math.sin(delta_lambda / 2.0)
    haversine = (
        sin_half_phi * sin_half_phi
        + math.cos(phi1) * math.cos(phi2) * sin_half_lambda * sin_half_lambda
    )
    clamped = min(1.0, max(0.0, haversine))
    angular_distance = 2.0 * math.atan2(math.sqrt(clamped), math.sqrt(1.0 - clamped))
    return EARTH_RADIUS_M * angular_distance


def sort_photos_deterministically(photos: list[PhotoRecord]) -> list[PhotoRecord]:
    """Order photos oldest-first, placing undated photos last, then by path."""
    return sorted(
        photos,
        key=lambda photo: (
            photo.taken_at is None,
            photo.taken_at or datetime.max,
            photo.relative_path.as_posix().lower(),
        ),
    )


def cluster_photos(
    photos: list[PhotoRecord],
    radius_m: float = DEFAULT_CLUSTER_RADIUS_M,
) -> list[PhotoCluster]:
    """Group photos within radius_m of each cluster's running mean position."""
    if not math.isfinite(radius_m) or radius_m <= 0:
        raise ValueError("radius_m must be a finite number greater than 0.")

    clusters: list[PhotoCluster] = []
    for photo in sort_photos_deterministically(photos):
        nearest_cluster: PhotoCluster | None = None
        nearest_distance = math.inf

        for cluster in clusters:
            distance = haversine_distance_m(
                photo.lat,
                photo.lng,
                cluster.lat,
                cluster.lng,
            )
            if distance <= radius_m and distance < nearest_distance:
                nearest_distance = distance
                nearest_cluster = cluster

        if nearest_cluster is not None:
            nearest_cluster.photos.append(photo)
        else:
            clusters.append(PhotoCluster(photos=[photo]))

    return clusters


def collect_image_files(raw_dir: Path) -> list[Path]:
    """Recursively collect supported image files while skipping hidden files."""
    if not raw_dir.exists() or not raw_dir.is_dir():
        raise FileNotFoundError(
            f"Raw photo directory not found: {raw_dir}. "
            "Create it and place your original JPEG/HEIC photos inside."
        )

    matched_files: list[Path] = []
    for candidate in raw_dir.rglob("*"):
        if not candidate.is_file():
            continue
        if candidate.name.startswith(HIDDEN_FILE_PREFIX):
            continue
        if candidate.suffix.lower() not in SUPPORTED_EXTENSIONS:
            continue
        matched_files.append(candidate)

    return sorted(
        matched_files,
        key=lambda file_path: file_path.relative_to(raw_dir).as_posix().lower(),
    )


def _import_pillow() -> tuple[Any, Any]:
    """Import Pillow modules lazily and fail with an actionable message if absent."""
    try:
        from PIL import Image, ImageOps
    except ImportError as error:
        raise RuntimeError(
            "Pillow is not installed. Run: pip install -r requirements.txt"
        ) from error
    return Image, ImageOps


def register_heif_if_needed(image_paths: list[Path]) -> None:
    """Register pillow-heif opener only when HEIC/HEIF inputs are present."""
    if not any(path.suffix.lower() in HEIC_EXTENSIONS for path in image_paths):
        return
    try:
        import pillow_heif
    except ImportError as error:
        raise RuntimeError(
            "HEIC/HEIF files detected, but pillow-heif is not installed. "
            "Run: pip install -r requirements.txt"
        ) from error
    pillow_heif.register_heif_opener()


def read_image_metadata(source_path: Path) -> PhotoMetadata | None:
    """Open an image file and extract EXIF GPS coordinates and timestamp."""
    image_mod, _ = _import_pillow()
    with image_mod.open(source_path) as image:
        return parse_metadata_from_exif(image.getexif())


def export_webp(
    source_path: Path,
    target_path: Path,
    max_side_px: int = DEFAULT_MAX_IMAGE_SIDE_PX,
    quality: int = DEFAULT_WEBP_QUALITY,
) -> None:
    """Transpose, resize, strip EXIF metadata, and save an image as WebP."""
    image_mod, image_ops = _import_pillow()
    target_path.parent.mkdir(parents=True, exist_ok=True)

    with image_mod.open(source_path) as image:
        transposed = image_ops.exif_transpose(image)
        has_alpha = transposed.mode in ALPHA_MODES or (
            transposed.mode == PALETTE_MODE
            and TRANSPARENCY_INFO_KEY in transposed.info
        )
        target_mode = RGBA_MODE if has_alpha else RGB_MODE
        prepared = (
            transposed
            if transposed.mode == target_mode
            else transposed.convert(target_mode)
        )
        prepared.thumbnail((max_side_px, max_side_px), image_mod.Resampling.LANCZOS)
        # Omitting exif=... strips original GPS and camera metadata from web assets.
        prepared.save(
            target_path,
            format="WEBP",
            quality=quality,
            method=WEBP_SAVE_METHOD,
        )


def load_existing_places(places_path: Path) -> list[dict[str, Any]]:
    """Load an existing places.json array, or return an empty list if absent."""
    if not places_path.exists():
        return []

    raw_text = places_path.read_text(encoding="utf-8")
    if not raw_text.strip():
        raise ValueError(f"Existing places file is empty: {places_path}")

    parsed = json.loads(raw_text)
    if not isinstance(parsed, list):
        raise ValueError(f"Existing places file must contain a JSON array: {places_path}")

    entries: list[dict[str, Any]] = []
    for index, entry in enumerate(parsed):
        if not isinstance(entry, dict):
            raise ValueError(
                f"Entry at index {index} in {places_path} must be a JSON object."
            )
        entries.append(entry)
    return entries


def write_places_json(places_path: Path, entries: list[dict[str, Any]]) -> None:
    """Write normalized places entries as formatted UTF-8 JSON."""
    places_path.parent.mkdir(parents=True, exist_ok=True)
    serialized = json.dumps(entries, ensure_ascii=False, indent=2) + "\n"
    places_path.write_text(serialized, encoding="utf-8")


def _extract_entry_image_urls(entry: dict[str, Any]) -> set[str]:
    """Collect non-empty image URLs referenced by an existing place entry."""
    urls: set[str] = set()
    primary = entry.get("image")
    if isinstance(primary, str) and primary.strip():
        urls.add(primary.strip())

    gallery = entry.get("images")
    if isinstance(gallery, list):
        for item in gallery:
            if isinstance(item, str) and item.strip():
                urls.add(item.strip())
    return urls


def _get_non_empty_str(entry: dict[str, Any] | None, key: str) -> str:
    """Return a trimmed string field from an optional dict, else empty string."""
    if not entry:
        return ""
    value = entry.get(key)
    return value.strip() if isinstance(value, str) else ""


def _earliest_iso_date(photos: list[PhotoRecord]) -> str:
    """Return the earliest ISO capture date in a sorted cluster, else empty string."""
    for photo in photos:
        if photo.taken_at is not None:
            return photo.taken_at.strftime(ISO_DATE_FORMAT)
    return ""


def _build_unique_cluster_id(
    photos: list[PhotoRecord],
    used_ids: set[str],
) -> str:
    """Build a deterministic, URL-safe, unique ID for a newly discovered cluster."""
    date_part = _earliest_iso_date(photos) or UNDATED_ID_PART
    joined_paths = "|".join(
        sorted(photo.relative_path.as_posix() for photo in photos)
    )
    digest = hashlib.sha256(joined_paths.encode("utf-8")).hexdigest()[
        :CLUSTER_HASH_LENGTH
    ]
    base_id = f"{CLUSTER_ID_PREFIX}-{date_part}-{digest}"
    candidate = base_id
    suffix = 2
    while candidate in used_ids:
        candidate = f"{base_id}-{suffix}"
        suffix += 1
    return candidate


def choose_preview_and_gallery(
    photos: list[PhotoRecord],
    existing_entry: dict[str, Any] | None,
) -> tuple[str, list[str]]:
    """Select cover preview URL and return deduplicated gallery with cover first."""
    all_urls = [photo.output_url for photo in photos]
    url_set = set(all_urls)

    cover_url = next((photo.output_url for photo in photos if photo.is_cover), "")
    if not cover_url:
        existing_preview = _get_non_empty_str(existing_entry, "image")
        if existing_preview in url_set:
            cover_url = existing_preview
    if not cover_url:
        cover_url = all_urls[0]

    remaining = [url for url in all_urls if url != cover_url]
    return cover_url, [cover_url, *remaining]


def _find_matching_existing(
    cluster_urls: set[str],
    existing_entries: list[dict[str, Any]],
    matched_indices: set[int],
) -> tuple[int | None, dict[str, Any] | None]:
    """Find the first unmatched existing place sharing any photo URL with cluster."""
    for index, entry in enumerate(existing_entries):
        if index in matched_indices:
            continue
        if _extract_entry_image_urls(entry) & cluster_urls:
            return index, entry
    return None, None


def merge_with_existing(
    clusters: list[PhotoCluster],
    existing_entries: list[dict[str, Any]],
    coord_decimals: int = DEFAULT_COORD_DECIMALS,
) -> MergeResult:
    """Merge new photo clusters with existing places.json entries safely.

    Unmatched existing entries are dropped only when they reference photos and
    every one of those photo URLs is already contained in the newly built
    clusters (preventing duplicates when re-clustering with a larger radius).
    """
    merged: list[dict[str, Any]] = []
    matched_indices: set[int] = set()
    used_ids: set[str] = set()
    all_cluster_urls: set[str] = {
        photo.output_url for cluster in clusters for photo in cluster.photos
    }

    for cluster_index, cluster in enumerate(clusters, start=1):
        ordered_photos = sort_photos_deterministically(cluster.photos)
        cluster_urls = {photo.output_url for photo in ordered_photos}
        match_index, existing_entry = _find_matching_existing(
            cluster_urls,
            existing_entries,
            matched_indices,
        )
        if match_index is not None:
            matched_indices.add(match_index)

        existing_id = _get_non_empty_str(existing_entry, "id")
        if (
            existing_id
            and VALID_ID_PATTERN.match(existing_id)
            and existing_id not in used_ids
        ):
            entry_id = existing_id
        else:
            entry_id = _build_unique_cluster_id(ordered_photos, used_ids)
        used_ids.add(entry_id)

        earliest_date = _earliest_iso_date(ordered_photos)
        default_title = (
            f"{DEFAULT_TITLE_PREFIX} {cluster_index} ({earliest_date})"
            if earliest_date
            else f"{DEFAULT_TITLE_PREFIX} {cluster_index}"
        )
        title = _get_non_empty_str(existing_entry, "title") or default_title
        description = (
            _get_non_empty_str(existing_entry, "description")
            or DEFAULT_PLACE_DESCRIPTION
        )
        date = _get_non_empty_str(existing_entry, "date") or earliest_date
        preview_url, gallery_urls = choose_preview_and_gallery(
            ordered_photos,
            existing_entry,
        )

        merged.append(
            {
                "id": entry_id,
                "title": title,
                "lat": round(cluster.lat, coord_decimals),
                "lng": round(cluster.lng, coord_decimals),
                "description": description,
                "date": date,
                "image": preview_url,
                "images": gallery_urls,
            }
        )

    preserved_count = 0
    absorbed_count = 0
    for index, entry in enumerate(existing_entries):
        if index in matched_indices:
            continue
        entry_urls = _extract_entry_image_urls(entry)
        if entry_urls and entry_urls.issubset(all_cluster_urls):
            absorbed_count += 1
            entry_label = _get_non_empty_str(entry, "id") or f"index {index}"
            LOGGER.info(
                "Dropped absorbed existing entry '%s' (all photos merged into new clusters).",
                entry_label,
            )
            continue
        merged.append(entry)
        preserved_count += 1

    return MergeResult(
        entries=merged,
        preserved_count=preserved_count,
        absorbed_count=absorbed_count,
    )


def build_places_from_folder(
    raw_dir: Path,
    images_dir: Path,
    places_path: Path,
    radius_m: float = DEFAULT_CLUSTER_RADIUS_M,
    max_side_px: int = DEFAULT_MAX_IMAGE_SIDE_PX,
    quality: int = DEFAULT_WEBP_QUALITY,
    coord_decimals: int = DEFAULT_COORD_DECIMALS,
    dry_run: bool = False,
    metadata_reader: Callable[[Path], PhotoMetadata | None] = read_image_metadata,
    image_exporter: Callable[[Path, Path, int, int], None] = export_webp,
) -> BuildSummary:
    """Orchestrate scanning, metadata extraction, clustering, export, and JSON merge."""
    validate_options(radius_m, max_side_px, quality, coord_decimals)
    image_files = collect_image_files(raw_dir)
    if metadata_reader is read_image_metadata or image_exporter is export_webp:
        register_heif_if_needed(image_files)

    existing_entries = load_existing_places(places_path)
    gps_photos: list[PhotoRecord] = []
    missing_gps: list[str] = []
    failed_files: list[str] = []

    for source_path in image_files:
        relative_path = source_path.relative_to(raw_dir)
        rel_label = relative_path.as_posix()
        try:
            metadata = metadata_reader(source_path)
        except Exception as error:  # noqa: BLE001 - isolate single corrupt images
            LOGGER.warning("Failed to read %s: %s", rel_label, error)
            failed_files.append(rel_label)
            continue

        if metadata is None:
            missing_gps.append(rel_label)
            continue

        output_filename = build_output_filename(relative_path)
        gps_photos.append(
            PhotoRecord(
                source_path=source_path,
                relative_path=relative_path,
                output_filename=output_filename,
                output_url=build_asset_url(output_filename),
                lat=metadata.lat,
                lng=metadata.lng,
                taken_at=metadata.taken_at,
                is_cover=is_cover_filename(relative_path.stem),
            )
        )

    clusters = cluster_photos(gps_photos, radius_m=radius_m)
    merge_result = merge_with_existing(
        clusters,
        existing_entries,
        coord_decimals=coord_decimals,
    )

    exported_count = 0
    if not dry_run:
        for photo in gps_photos:
            target_path = images_dir / photo.output_filename
            image_exporter(photo.source_path, target_path, max_side_px, quality)
            exported_count += 1
        write_places_json(places_path, merge_result.entries)

    return BuildSummary(
        scanned_count=len(image_files),
        gps_count=len(gps_photos),
        missing_gps=tuple(missing_gps),
        failed_files=tuple(failed_files),
        cluster_count=len(clusters),
        preserved_count=merge_result.preserved_count,
        exported_count=exported_count,
        absorbed_count=merge_result.absorbed_count,
    )


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    """Parse command-line arguments for build_places.py."""
    parser = argparse.ArgumentParser(
        description=(
            "Extract EXIF GPS data from JPEG/HEIC originals, export WebP images, "
            "and update public/data/places.json."
        )
    )
    parser.add_argument("--raw-dir", type=Path, default=DEFAULT_RAW_DIR)
    parser.add_argument("--images-dir", type=Path, default=DEFAULT_IMAGES_DIR)
    parser.add_argument("--places-json", type=Path, default=DEFAULT_PLACES_JSON)
    parser.add_argument(
        "--radius-m",
        type=float,
        default=DEFAULT_CLUSTER_RADIUS_M,
        help=(
            "Cluster radius in meters around each pin's running mean "
            f"(default: {int(DEFAULT_CLUSTER_RADIUS_M)})."
        ),
    )
    parser.add_argument(
        "--max-size",
        type=int,
        default=DEFAULT_MAX_IMAGE_SIDE_PX,
    )
    parser.add_argument("--quality", type=int, default=DEFAULT_WEBP_QUALITY)
    parser.add_argument(
        "--coord-decimals",
        type=int,
        default=DEFAULT_COORD_DECIMALS,
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Preview clustering and missing GPS files without writing outputs.",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    """CLI entry point returning exit code 0 on success or 1 on failure."""
    configure_logging()
    args = parse_args(argv)

    try:
        summary = build_places_from_folder(
            raw_dir=args.raw_dir,
            images_dir=args.images_dir,
            places_path=args.places_json,
            radius_m=args.radius_m,
            max_side_px=args.max_size,
            quality=args.quality,
            coord_decimals=args.coord_decimals,
            dry_run=args.dry_run,
        )
    except (FileNotFoundError, RuntimeError, ValueError, json.JSONDecodeError) as error:
        LOGGER.error("%s", error)
        return 1

    mode_label = "DRY RUN" if args.dry_run else "DONE"
    LOGGER.info(
        "%s | scanned=%d gps=%d clusters=%d preserved=%d absorbed=%d exported=%d",
        mode_label,
        summary.scanned_count,
        summary.gps_count,
        summary.cluster_count,
        summary.preserved_count,
        summary.absorbed_count,
        summary.exported_count,
    )

    if summary.missing_gps:
        LOGGER.warning("Photos without valid GPS (%d):", len(summary.missing_gps))
        for file_name in summary.missing_gps:
            LOGGER.warning("  - %s", file_name)

    if summary.failed_files:
        LOGGER.warning("Unreadable photos skipped (%d):", len(summary.failed_files))
        for file_name in summary.failed_files:
            LOGGER.warning("  - %s", file_name)

    return 0


if __name__ == "__main__":
    sys.exit(main())