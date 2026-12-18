
"""
Secret Santa - AWS Lambda API
Creates and stores Secret Santa rooms in DynamoDB.
"""

import json
import random
import string
import uuid
from datetime import datetime, timezone
from decimal import Decimal

from validators import validate_create_room
from db import save_item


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
    """Generate a room invitation code."""
    characters = string.ascii_uppercase + string.digits
    suffix = "".join(random.choices(characters, k=5))
    return f"SANTA-{suffix}"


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
                "message": "Method not allowed. Use POST."
            })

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

        room = validate_create_room(body)

        # Generate a unique invitation code.
        room_code = generate_room_code()

        # Create the DynamoDB record.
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

        # Save the room in DynamoDB.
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

    except ValueError as error:
        return create_response(400, {
            "success": False,
            "message": str(error)
        })

    except Exception:
        print("Unexpected error while creating room.")
        return create_response(500, {
            "success": False,
            "message": "An internal server error occurred."
        })
