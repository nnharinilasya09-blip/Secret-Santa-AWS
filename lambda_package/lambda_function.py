
"""
Secret Santa - AWS Lambda API
Handles room creation and participant joining.
"""

import json
import random
import string
import uuid
import base64

from datetime import datetime, timezone
from decimal import Decimal

from validators import (
    validate_create_room,
    validate_join_room,
    validate_room_code
)

from db import save_item, get_item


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


def generate_room_code():
    characters = string.ascii_uppercase + string.digits
    suffix = "".join(random.choices(characters, k=5))
    return f"SANTA-{suffix}"


def parse_body(event):
    raw_body = event.get("body")

    if not raw_body:
        raise ValueError("Request body is required.")

    if event.get("isBase64Encoded"):
        raw_body = base64.b64decode(raw_body).decode("utf-8")

    try:
        body = json.loads(raw_body) if isinstance(raw_body, str) else raw_body
    except (json.JSONDecodeError, TypeError):
        raise ValueError("Request body must contain valid JSON.")

    if not isinstance(body, dict):
        raise ValueError("Request body must be a JSON object.")

    return body


def create_room(body):
    room = validate_create_room(body)

    # Generate a code that is not already in use.
    room_code = None

    for _ in range(10):
        candidate = generate_room_code()

        if get_item(f"ROOM#{candidate}", "METADATA") is None:
            room_code = candidate
            break

    if room_code is None:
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
        "created_at": datetime.now(timezone.utc).isoformat()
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


def join_room(room_code, body):
    room_code = validate_room_code(room_code)

    # Validate the participant name and invitation code.
    body["room_code"] = room_code
    participant = validate_join_room(body)

    # Check whether the room exists.
    room = get_item(
        f"ROOM#{participant['room_code']}",
        "METADATA"
    )

    if room is None:
        return create_response(404, {
            "success": False,
            "message": "Room not found. Check your invitation code."
        })

    if room.get("status") != "OPEN":
        return create_response(409, {
            "success": False,
            "message": "This room is not accepting participants."
        })

    participant_id = str(uuid.uuid4())

    participant_item = {
        "PK": f"ROOM#{participant['room_code']}",
        "SK": f"PARTICIPANT#{participant_id}",
        "participant_id": participant_id,
        "participant_name": participant["participant_name"],
        "joined_at": datetime.now(timezone.utc).isoformat()
    }

    save_item(participant_item)

    return create_response(201, {
        "success": True,
        "message": "You joined the Secret Santa room successfully!",
        "participant": {
            "participant_id": participant_id,
            "participant_name": participant["participant_name"]
        },
        "room": {
            "room_code": participant["room_code"],
            "room_name": room["room_name"],
            "status": room["status"]
        }
    })


def lambda_handler(event, context):
    try:
        method = (
            event.get("requestContext", {})
            .get("http", {})
            .get("method")
            or event.get("httpMethod")
        )

        if method == "OPTIONS":
            return create_response(200, {
                "success": True,
                "message": "CORS preflight successful"
            })

        if method != "POST":
            return create_response(405, {
                "success": False,
                "message": "Method not allowed."
            })

        body = parse_body(event)

        # API Gateway HTTP API path information.
        path_parameters = event.get("pathParameters") or {}
        route_key = event.get("routeKey", "")
        path = event.get("rawPath") or event.get("path", "")

        if route_key == "POST /rooms" or path.rstrip("/") == "/rooms":
            return create_room(body)

        room_code = path_parameters.get("room_code")

        if (
            route_key == "POST /rooms/{room_code}/join"
            or (path.endswith("/join") and room_code)
        ):
            return join_room(room_code, body)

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
        print("Unexpected API error:", repr(error))

        return create_response(500, {
            "success": False,
            "message": "An internal server error occurred."
        })
