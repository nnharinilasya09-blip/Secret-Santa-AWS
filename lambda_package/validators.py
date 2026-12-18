
"""
validators.py

Central validation functions for the Secret Santa backend.

These functions validate data received by API Gateway/Lambda.
They do not depend on HTML, CSS, JavaScript, AWS, or external packages.
"""

import math
import re
from datetime import date
from urllib.parse import urlparse


# --------------------------------------------------
# CONFIGURATION
# --------------------------------------------------

ALLOWED_CURRENCIES = {"USD", "INR", "EUR", "GBP"}

ROOM_CODE_PATTERN = re.compile(r"^SANTA-[A-Z0-9]{5}$")

MAX_ROOM_NAME = 70
MAX_PERSON_NAME = 70
MAX_NOTE_LENGTH = 300
MAX_WISHLIST_ITEMS = 10
MIN_WISHLIST_ITEMS = 4

MAX_DESCRIPTION_LENGTH = 300
MAX_PRICE_LENGTH = 30


# --------------------------------------------------
# COMMON VALIDATION HELPERS
# --------------------------------------------------

def require_dict(data, field="request"):
    """Ensure the supplied value is a dictionary."""
    if not isinstance(data, dict):
        raise ValueError(f"{field} must be a JSON object.")


def require_string(value, field, max_length, required=True):
    """Validate and return a trimmed string."""
    if not isinstance(value, str):
        raise ValueError(f"{field} must be text.")

    value = value.strip()

    if required and not value:
        raise ValueError(f"{field} is required.")

    if len(value) > max_length:
        raise ValueError(
            f"{field} cannot exceed {max_length} characters."
        )

    return value


def validate_positive_number(value, field="budget"):
    """Validate a positive, finite number."""
    if isinstance(value, bool):
        raise ValueError(f"{field} must be a positive number.")

    try:
        number = float(value)
    except (TypeError, ValueError):
        raise ValueError(f"{field} must be a valid number.")

    if not math.isfinite(number) or number <= 0:
        raise ValueError(f"{field} must be greater than zero.")

    return number


def validate_date(value, field="reveal_date"):
    """Validate a date in YYYY-MM-DD format."""
    value = require_string(value, field, 10)

    try:
        parsed = date.fromisoformat(value)
    except ValueError:
        raise ValueError(
            f"{field} must be a valid date in YYYY-MM-DD format."
        )

    return parsed.isoformat()


# --------------------------------------------------
# ROOM CREATION VALIDATION
# --------------------------------------------------

def validate_create_room(data):
    """
    Expected backend request:

    {
        "room_name": "Office Christmas",
        "organizer_name": "Alex",
        "budget": 1000,
        "currency": "INR",
        "reveal_date": "2026-12-25",
        "note": "Happy Christmas!"
    }
    """
    require_dict(data)

    room_name = require_string(
        data.get("room_name"), "room_name", MAX_ROOM_NAME
    )

    organizer_name = require_string(
        data.get("organizer_name"),
        "organizer_name",
        MAX_PERSON_NAME
    )

    budget = validate_positive_number(data.get("budget"))

    currency = require_string(
        data.get("currency"), "currency", 3
    ).upper()

    if currency not in ALLOWED_CURRENCIES:
        raise ValueError("Unsupported currency.")

    reveal_date = validate_date(data.get("reveal_date"))

    note = require_string(
        data.get("note", ""),
        "note",
        MAX_NOTE_LENGTH,
        required=False
    )

    return {
        "room_name": room_name,
        "organizer_name": organizer_name,
        "budget": budget,
        "currency": currency,
        "reveal_date": reveal_date,
        "note": note
    }


# --------------------------------------------------
# ROOM CODE VALIDATION
# --------------------------------------------------

def validate_room_code(code):
    """Validate the invitation code format."""
    code = require_string(code, "room_code", 11).upper()

    if not ROOM_CODE_PATTERN.fullmatch(code):
        raise ValueError("Invalid room invitation code.")

    return code


# --------------------------------------------------
# JOIN ROOM VALIDATION
# --------------------------------------------------

def validate_join_room(data):
    """
    Expected backend request:

    {
        "room_code": "SANTA-X7K92",
        "participant_name": "Alex"
    }
    """
    require_dict(data)

    room_code = validate_room_code(data.get("room_code"))

    participant_name = require_string(
        data.get("participant_name"),
        "participant_name",
        MAX_PERSON_NAME
    )

    return {
        "room_code": room_code,
        "participant_name": participant_name
    }


# --------------------------------------------------
# WISHLIST VALIDATION
# --------------------------------------------------

def validate_wishlist(data, require_minimum=False):
    """
    Expected backend request:

    {
        "items": [
            {
                "name": "Book",
                "description": "A mystery novel",
                "url": "https://example.com/book",
                "price": "₹500"
            }
        ]
    }

    Minimum four items are required before the draw,
    not necessarily when saving an incomplete wishlist.
    """
    require_dict(data)

    items = data.get("items")

    if not isinstance(items, list):
        raise ValueError("Wishlist items must be a list.")

    if len(items) > MAX_WISHLIST_ITEMS:
        raise ValueError("A wishlist cannot contain more than 10 gifts.")

    if require_minimum and len(items) < MIN_WISHLIST_ITEMS:
        raise ValueError("At least 4 wishlist items are required.")

    validated_items = []

    for index, item in enumerate(items):
        require_dict(item, f"wishlist item {index + 1}")

        name = require_string(
            item.get("name"),
            f"wishlist item {index + 1} name",
            80
        )

        description = require_string(
            item.get("description", ""),
            "description",
            MAX_DESCRIPTION_LENGTH,
            required=False
        )

        url = require_string(
            item.get("url", ""),
            "url",
            2048,
            required=False
        )

        if url:
            parsed_url = urlparse(url)

            if (
                parsed_url.scheme not in {"http", "https"}
                or not parsed_url.netloc
            ):
                raise ValueError(
                    f"Wishlist item {index + 1} has an invalid URL."
                )

        price = require_string(
            item.get("price", ""),
            "price",
            MAX_PRICE_LENGTH,
            required=False
        )

        validated_items.append({
            "name": name,
            "description": description,
            "url": url,
            "price": price
        })

    return validated_items


# --------------------------------------------------
# EXCLUSION VALIDATION
# --------------------------------------------------

def validate_exclusions(data, participant_id, room_participant_ids):
    """
    Validate exclusions selected by one participant.

    Example:

    {
        "exclusions": ["participant_123", "participant_456"]
    }

    participant_id must come from authenticated server context,
    not from an untrusted request field.
    """
    require_dict(data)

    exclusions = data.get("exclusions")

    if not isinstance(exclusions, list):
        raise ValueError("Exclusions must be a list.")

    if not isinstance(participant_id, str) or not participant_id:
        raise ValueError("Invalid authenticated participant.")

    valid_ids = set(room_participant_ids)

    if participant_id not in valid_ids:
        raise ValueError("Participant does not belong to this room.")

    if len(exclusions) != len(set(exclusions)):
        raise ValueError("Duplicate exclusions are not allowed.")

    if participant_id in exclusions:
        raise ValueError("You cannot exclude yourself.")

    for excluded_id in exclusions:
        if not isinstance(excluded_id, str) or excluded_id not in valid_ids:
            raise ValueError("An excluded participant is not in this room.")

    if len(exclusions) >= len(valid_ids) - 1:
        raise ValueError(
            "You must leave at least one possible recipient."
        )

    return exclusions


# --------------------------------------------------
# DRAW READINESS VALIDATION
# --------------------------------------------------

def validate_draw_ready(participants):
    """
    Check whether a room is ready for the Secret Santa draw.

    Matching feasibility is checked separately by santa_matcher.py.
    """
    if not isinstance(participants, list):
        raise ValueError("Participants must be a list.")

    if len(participants) < 3:
        raise ValueError("At least 3 participants are required.")

    participant_ids = []

    for participant in participants:
        require_dict(participant, "participant")

        pid = participant.get("participant_id")

        if not isinstance(pid, str) or not pid.strip():
            raise ValueError("Every participant needs a valid ID.")

        participant_ids.append(pid)

    if len(participant_ids) != len(set(participant_ids)):
        raise ValueError("Duplicate participant IDs were found.")

    valid_ids = set(participant_ids)

    for participant in participants:
        wishlist = participant.get("wishlist", [])

        if not isinstance(wishlist, list):
            raise ValueError("A participant has an invalid wishlist.")

        if len(wishlist) < MIN_WISHLIST_ITEMS:
            raise ValueError(
                f"Participant {participant['participant_id']} "
                "must add at least 4 wishlist items."
            )

        if len(wishlist) > MAX_WISHLIST_ITEMS:
            raise ValueError("A wishlist cannot exceed 10 items.")

        exclusions = participant.get("exclusions", [])

        if not isinstance(exclusions, list):
            raise ValueError("Participant exclusions must be a list.")

        if len(exclusions) != len(set(exclusions)):
            raise ValueError("Duplicate exclusions were found.")

        if participant["participant_id"] in exclusions:
            raise ValueError("A participant cannot exclude themselves.")

        if not set(exclusions).issubset(valid_ids):
            raise ValueError("An exclusion references an unknown participant.")

        if len(exclusions) >= len(valid_ids) - 1:
            raise ValueError(
                "A participant has excluded all possible recipients."
            )

    return True
