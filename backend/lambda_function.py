
"""
Secret Santa - AWS Lambda API

Features:
1. Create a Secret Santa room.
2. Join an existing Secret Santa room.
3. Store rooms and participants in DynamoDB.
"""

import json
import random
import string
import uuid

from datetime import datetime, timezone, date
from decimal import Decimal

from validators import (
    validate_create_room,
    validate_join_room
)

from db import (
    save_item,
    get_item,
    get_items_by_partition
)


# --------------------------------------------------
# RESPONSE HELPER
# --------------------------------------------------

def create_response(status_code, data):

    return {
        "statusCode": status_code,
        "headers": {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Headers": "Content-Type,Authorization",
            "Access-Control-Allow-Methods": "OPTIONS,POST"
        },
        "body": json.dumps(data)
    }


# --------------------------------------------------
# ROOM CODE GENERATOR
# --------------------------------------------------

def generate_room_code():

    characters = string.ascii_uppercase + string.digits

    suffix = "".join(
        random.choices(characters, k=5)
    )

    return f"SANTA-{suffix}"


# --------------------------------------------------
# CREATE ROOM
# --------------------------------------------------

def create_room(body):

    room = validate_create_room(body)

    # Generate an unused room code.
    for attempt in range(10):

        room_code = generate_room_code()

        existing_room = get_item(
            f"ROOM#{room_code}",
            "METADATA"
        )

        if existing_room is None:
            break

    else:
        raise RuntimeError("Could not generate a unique room code.")

    room_item = {
        "PK": f"ROOM#{room_code}",
        "SK": "METADATA",
        "room_id": str(uuid.uuid4()),
        "room_code": room_code,
        "room_name": room["room_name"],
        "organizer_name": room["organizer_name"],
        "budget": Decimal(str(room["budget"])),
        "currency": room["currency"],
        "reveal_date": room["reveal_date"],
        "note": room["note"],
        "status": "OPEN",
        "created_at": datetime.now(
            timezone.utc
        ).isoformat()
    }

    save_item(room_item)

    return create_response(201, {
        "success": True,
        "message": "Secret Santa room created successfully!",
        "room_code": room_code,
        "room": {
            "room_name": room["room_name"],
            "organizer_name": room["organizer_name"],
            "budget": room["budget"],
            "currency": room["currency"],
            "reveal_date": room["reveal_date"],
            "status": "OPEN"
        }
    })


# --------------------------------------------------
# JOIN ROOM
# --------------------------------------------------

def join_room(body, path_room_code):

    # Use the invitation code from the API URL.
    if path_room_code:
        body["room_code"] = path_room_code

    join_data = validate_join_room(body)

    room_code = join_data["room_code"]
    participant_name = join_data["participant_name"]

    partition_key = f"ROOM#{room_code}"

    # Check whether the room exists.
    room = get_item(
        partition_key,
        "METADATA"
    )

    if room is None:
        return create_response(404, {
            "success": False,
            "message": "Room not found. Check your invitation code."
        })

    # Check whether the room is still open.
    if room.get("status") != "OPEN":
        return create_response(400, {
            "success": False,
            "message": "This room is no longer accepting participants."
        })

    # Check invitation expiry.
    reveal_date = date.fromisoformat(room["reveal_date"])
    current_date = datetime.now(timezone.utc).date()

    if current_date > reveal_date:
        return create_response(400, {
            "success": False,
            "message": "This invitation code has expired."
        })

    # Retrieve existing room participants.
    existing_items = get_items_by_partition(partition_key)

    participants = [
        item for item in existing_items
        if item.get("SK", "").startswith("PARTICIPANT#")
    ]

    # Prevent duplicate participant names (case-insensitive).
    for participant in participants:

        existing_name = participant.get(
            "participant_name", ""
        )

        if existing_name.casefold() == participant_name.casefold():

            return create_response(409, {
                "success": False,
                "message": "This participant name is already taken."
            })

    # Generate participant ID.
    participant_id = str(uuid.uuid4())

    participant_item = {
        "PK": partition_key,
        "SK": f"PARTICIPANT#{participant_id}",
        "participant_id": participant_id,
        "participant_name": participant_name,
        "wishlist": [],
        "exclusions": [],
        "wishlist_completed": False,
        "joined_at": datetime.now(
            timezone.utc
        ).isoformat()
    }

    # Save participant in DynamoDB.
    save_item(participant_item)

    return create_response(201, {
        "success": True,
        "message": "You have successfully joined the Secret Santa room!",
        "participant": {
            "participant_id": participant_id,
            "participant_name": participant_name,
            "room_code": room_code,
            "wishlist_completed": False
        }
    })


# --------------------------------------------------
# MAIN LAMBDA HANDLER
# --------------------------------------------------

def lambda_handler(event, context):

    try:

        method = (
            event.get("requestContext", {})
            .get("http", {})
            .get("method")
            or event.get("httpMethod")
        )

        # CORS preflight.
        if method == "OPTIONS":

            return create_response(200, {
                "success": True,
                "message": "CORS preflight successful"
            })

        if method != "POST":

            return create_response(405, {
                "success": False,
                "message": "Method not allowed. Use POST."
            })

        # Read request body.
        raw_body = event.get("body")

        if not raw_body:

            return create_response(400, {
                "success": False,
                "message": "Request body is required."
            })

        try:
            body = json.loads(raw_body)

        except (json.JSONDecodeError, TypeError):

            return create_response(400, {
                "success": False,
                "message": "Request body must contain valid JSON."
            })

        if not isinstance(body, dict):

            return create_response(400, {
                "success": False,
                "message": "Request body must be a JSON object."
            })

        # Read API Gateway path.
        path = (
            event.get("rawPath")
            or event.get("path")
            or ""
        )

        path_parameters = event.get(
            "pathParameters"
        ) or {}

        path_room_code = path_parameters.get("room_code")

        # JOIN ROOM ROUTE
        if path.rstrip("/").endswith("/join"):

            return join_room(
                body,
                path_room_code
            )

        # CREATE ROOM ROUTE
        if path.rstrip("/") == "/rooms":

            return create_room(body)

        return create_response(404, {
            "success": False,
            "message": "API route not found."
        })

    except ValueError as error:

        return create_response(400, {
            "success": False,
            "message": str(error)
        })

    except Exception as error:

        print(
            "Unexpected Lambda error:",
            type(error).__name__,
            str(error)
        )

        return create_response(500, {
            "success": False,
            "message": "An internal server error occurred."
        })
