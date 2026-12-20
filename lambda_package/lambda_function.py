"""
Secret Santa - AWS Lambda API
Handles Cognito Email OTP authentication, password reset, profile updates,
room creation, participant joining (idempotent), room retrieval, unique wishlists,
gift exclusions, server-side draw, match reveal, and anonymous post-draw chat.
"""

import json
import random
import string
import uuid
import base64
import os
import re

from datetime import datetime, timezone
from decimal import Decimal

import boto3
from botocore.exceptions import ClientError

from validators import (
    validate_create_room,
    validate_join_room,
    validate_room_code
)

from db import save_item, get_item, query_room, update_item

COGNITO_CLIENT_ID = os.environ.get("COGNITO_CLIENT_ID", "")
cognito = boto3.client(
    "cognito-idp",
    region_name=os.environ.get("AWS_REGION", "ap-southeast-2")
)


def _json_default(obj):
    if isinstance(obj, Decimal):
        return int(obj) if obj % 1 == 0 else float(obj)
    raise TypeError(f"Object of type {type(obj).__name__} is not JSON serializable")


def create_response(status_code, data):
    return {
        "statusCode": status_code,
        "headers": {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Headers": "Content-Type,Authorization",
            "Access-Control-Allow-Methods": "OPTIONS,GET,POST,PUT,DELETE"
        },
        "body": json.dumps(data, default=_json_default)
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


def extract_room_code(path_parameters, path):
    """Extract room_code from API Gateway pathParameters or fall back to parsing the URL path."""
    code = (
        path_parameters.get("room_code")
        or path_parameters.get("roomCode")
        or path_parameters.get("code")
    )
    if code:
        return code

    parts = [p for p in path.strip("/").split("/") if p]
    if "rooms" in parts:
        idx = parts.index("rooms")
        if idx + 1 < len(parts):
            return parts[idx + 1]

    return None


def extract_participant_id(path_parameters, path):
    """Extract participant_id from pathParameters or URL path."""
    pid = (
        path_parameters.get("participant_id")
        or path_parameters.get("participantId")
    )
    if pid:
        return pid

    parts = [p for p in path.strip("/").split("/") if p]
    if "participants" in parts:
        idx = parts.index("participants")
        if idx + 1 < len(parts):
            return parts[idx + 1]

    return None


# --------------------------------------------------
# AUTHENTICATION (AMAZON COGNITO + EMAIL OTP + PROFILE)
# --------------------------------------------------

def register_user(body):
    full_name = str(body.get("full_name") or "").strip()
    email = str(body.get("email") or "").strip().lower()
    password = str(body.get("password") or "")

    if not full_name or not email or not password:
        raise ValueError("Full name, email, and password are required.")

    if not re.match(r"^[^\s@]+@[^\s@]+\.[^\s@]+$", email):
        raise ValueError("Please enter a valid email address.")

    if len(password) < 8 or not re.search(r"[A-Z]", password) or not re.search(r"[0-9]", password):
        raise ValueError("Password must be at least 8 characters and include 1 uppercase letter and 1 number.")

    if not COGNITO_CLIENT_ID:
        raise RuntimeError("COGNITO_CLIENT_ID environment variable is not configured.")

    try:
        res = cognito.sign_up(
            ClientId=COGNITO_CLIENT_ID,
            Username=email,
            Password=password,
            UserAttributes=[
                {"Name": "email", "Value": email},
                {"Name": "name", "Value": full_name}
            ]
        )
        return create_response(201, {
            "success": True,
            "requires_verification": True,
            "message": "Verification OTP sent to your email! Please enter the 6-digit code.",
            "user": {
                "user_id": res.get("UserSub"),
                "full_name": full_name,
                "email": email
            }
        })
    except ClientError as e:
        code = e.response["Error"]["Code"]
        if code == "UsernameExistsException":
            return create_response(409, {
                "success": False,
                "message": "An account with this email already exists."
            })
        if code == "InvalidPasswordException":
            return create_response(400, {
                "success": False,
                "message": e.response["Error"]["Message"]
            })
        raise


def verify_otp(body):
    email = str(body.get("email") or "").strip().lower()
    otp_code = str(body.get("otp") or "").strip()

    if not email or not otp_code:
        raise ValueError("Email and 6-digit OTP code are required.")

    try:
        cognito.confirm_sign_up(
            ClientId=COGNITO_CLIENT_ID,
            Username=email,
            ConfirmationCode=otp_code
        )
        return create_response(200, {
            "success": True,
            "message": "Email verified! You can now sign in."
        })
    except ClientError as e:
        code = e.response["Error"]["Code"]
        if code in ("CodeMismatchException", "ExpiredCodeException"):
            return create_response(400, {
                "success": False,
                "message": "Invalid or expired OTP code. Please try again."
            })
        if code == "NotAuthorizedException":
            return create_response(200, {
                "success": True,
                "message": "Email is already verified! You can sign in."
            })
        raise


def resend_otp(body):
    email = str(body.get("email") or "").strip().lower()
    if not email:
        raise ValueError("Email is required.")

    try:
        cognito.resend_confirmation_code(
            ClientId=COGNITO_CLIENT_ID,
            Username=email
        )
        return create_response(200, {
            "success": True,
            "message": "A new OTP code has been sent to your email."
        })
    except ClientError as e:
        return create_response(400, {
            "success": False,
            "message": e.response["Error"]["Message"]
        })


def forgot_password(body):
    email = str(body.get("email") or "").strip().lower()
    if not email:
        raise ValueError("Email address is required.")

    if not COGNITO_CLIENT_ID:
        raise RuntimeError("COGNITO_CLIENT_ID environment variable is not configured.")

    try:
        cognito.forgot_password(
            ClientId=COGNITO_CLIENT_ID,
            Username=email
        )
        return create_response(200, {
            "success": True,
            "message": "Password reset OTP sent to your email!"
        })
    except ClientError as e:
        code = e.response["Error"]["Code"]
        if code == "UserNotFoundException":
            return create_response(404, {
                "success": False,
                "message": "No account found with this email address."
            })
        if code == "InvalidParameterException":
            return create_response(400, {
                "success": False,
                "message": "Please verify your email address before resetting your password."
            })
        return create_response(400, {
            "success": False,
            "message": e.response["Error"]["Message"]
        })


def confirm_forgot_password(body):
    email = str(body.get("email") or "").strip().lower()
    otp_code = str(body.get("otp") or "").strip()
    new_password = str(body.get("new_password") or "")

    if not email or not otp_code or not new_password:
        raise ValueError("Email, 6-digit OTP code, and new password are required.")

    if len(new_password) < 8 or not re.search(r"[A-Z]", new_password) or not re.search(r"[0-9]", new_password):
        raise ValueError("Password must be at least 8 characters and include 1 uppercase letter and 1 number.")

    if not COGNITO_CLIENT_ID:
        raise RuntimeError("COGNITO_CLIENT_ID environment variable is not configured.")

    try:
        cognito.confirm_forgot_password(
            ClientId=COGNITO_CLIENT_ID,
            Username=email,
            ConfirmationCode=otp_code,
            Password=new_password
        )
        return create_response(200, {
            "success": True,
            "message": "Password reset successful! You can now sign in with your new password."
        })
    except ClientError as e:
        code = e.response["Error"]["Code"]
        if code in ("CodeMismatchException", "ExpiredCodeException"):
            return create_response(400, {
                "success": False,
                "message": "Invalid or expired OTP code. Please try again."
            })
        return create_response(400, {
            "success": False,
            "message": e.response["Error"]["Message"]
        })


def login_user(body):
    email = str(body.get("email") or "").strip().lower()
    password = str(body.get("password") or "")

    if not email or not password:
        raise ValueError("Email and password are required.")

    if not COGNITO_CLIENT_ID:
        raise RuntimeError("COGNITO_CLIENT_ID environment variable is not configured.")

    try:
        auth_res = cognito.initiate_auth(
            ClientId=COGNITO_CLIENT_ID,
            AuthFlow="USER_PASSWORD_AUTH",
            AuthParameters={
                "USERNAME": email,
                "PASSWORD": password
            }
        )
        access_token = auth_res["AuthenticationResult"]["AccessToken"]
        user_info = cognito.get_user(AccessToken=access_token)
        attrs = {a["Name"]: a["Value"] for a in user_info.get("UserAttributes", [])}

        return create_response(200, {
            "success": True,
            "message": "Login successful!",
            "access_token": access_token,
            "user": {
                "user_id": attrs.get("sub", email),
                "full_name": attrs.get("name", email.split("@")[0]),
                "email": attrs.get("email", email)
            }
        })
    except ClientError as e:
        code = e.response["Error"]["Code"]
        if code == "UserNotConfirmedException":
            return create_response(403, {
                "success": False,
                "requires_verification": True,
                "message": "Please verify your email with the OTP code first."
            })
        if code in ("NotAuthorizedException", "UserNotFoundException"):
            return create_response(401, {
                "success": False,
                "message": "Invalid email or password."
            })
        raise


def update_profile(body):
    access_token = str(body.get("access_token") or "").strip()
    full_name = str(body.get("full_name") or "").strip()
    room_code = str(body.get("room_code") or "").strip().upper()
    participant_id = str(body.get("participant_id") or "").strip()
    city = str(body.get("city") or "").strip()
    address = str(body.get("address") or "").strip()

    if not access_token:
        return create_response(401, {
            "success": False,
            "message": "Session expired. Please sign out and sign in again to edit your profile."
        })

    if not full_name:
        raise ValueError("Full name is required.")

    try:
        cognito.update_user_attributes(
            AccessToken=access_token,
            UserAttributes=[{"Name": "name", "Value": full_name}]
        )
    except ClientError as e:
        code = e.response["Error"]["Code"]
        if code == "NotAuthorizedException":
            return create_response(401, {
                "success": False,
                "message": "Session expired. Please sign out and sign in again."
            })
        return create_response(400, {
            "success": False,
            "message": e.response["Error"]["Message"]
        })

    if room_code and participant_id:
        if not city or not address:
            raise ValueError("City and delivery address are required.")

        room_code = validate_room_code(room_code)
        participant = get_item(f"ROOM#{room_code}", f"PARTICIPANT#{participant_id}")
        if participant is not None:
            update_item(
                pk=f"ROOM#{room_code}",
                sk=f"PARTICIPANT#{participant_id}",
                update_expression="SET participant_name = :name, city = :city, address = :addr",
                expression_values={
                    ":name": full_name,
                    ":city": city,
                    ":addr": address
                }
            )

    return create_response(200, {
        "success": True,
        "message": "Profile updated successfully!",
        "profile": {
            "full_name": full_name,
            "city": city,
            "address": address
        }
    })


# --------------------------------------------------
# ROOMS, WISHLISTS, EXCLUSIONS, DRAW, MATCH & CHAT
# --------------------------------------------------

def create_room(body):
    room = validate_create_room(body)

    organizer_city = str(
        room.get("organizer_city")
        or body.get("organizer_city")
        or body.get("city")
        or ""
    ).strip()

    if not organizer_city:
        raise ValueError("Organizer city is required.")

    organizer_address = str(
        room.get("organizer_address")
        or body.get("organizer_address")
        or body.get("address")
        or ""
    ).strip()

    if not organizer_address:
        raise ValueError("Organizer delivery address is required.")

    organizer_user_id = str(body.get("user_id") or "").strip()

    room_code = None
    for _ in range(10):
        candidate = generate_room_code()
        if get_item(f"ROOM#{candidate}", "METADATA") is None:
            room_code = candidate
            break

    if room_code is None:
        raise RuntimeError("Could not generate a unique room code.")

    now_iso = datetime.now(timezone.utc).isoformat()
    room_id = str(uuid.uuid4())
    organizer_id = str(uuid.uuid4())

    room_item = {
        "PK": f"ROOM#{room_code}",
        "SK": "METADATA",
        "room_id": room_id,
        "room_code": room_code,
        "room_name": room["room_name"],
        "organizer_id": organizer_id,
        "organizer_name": room["organizer_name"],
        "budget": Decimal(str(room["budget"])),
        "currency": room["currency"],
        "reveal_date": room["reveal_date"],
        "note": room["note"],
        "status": "OPEN",
        "created_at": now_iso
    }

    organizer_item = {
        "PK": f"ROOM#{room_code}",
        "SK": f"PARTICIPANT#{organizer_id}",
        "user_id": organizer_user_id,
        "participant_id": organizer_id,
        "participant_name": room["organizer_name"],
        "city": organizer_city,
        "address": organizer_address,
        "is_organizer": True,
        "wishlist_items": [None] * 10,
        "wishlist_count": 0,
        "wishlist_completed": False,
        "exclusions": [],
        "joined_at": now_iso
    }

    save_item(room_item)
    save_item(organizer_item)

    return create_response(201, {
        "success": True,
        "message": "Secret Santa room created successfully!",
        "room_code": room_code,
        "room": {
            "room_id": room_id,
            "room_code": room_code,
            "room_name": room["room_name"],
            "organizer_id": organizer_id,
            "organizer_name": room["organizer_name"],
            "budget": room["budget"],
            "currency": room["currency"],
            "reveal_date": room["reveal_date"],
            "note": room["note"],
            "status": "OPEN"
        },
        "participant": {
            "participant_id": organizer_id,
            "participant_name": room["organizer_name"],
            "city": organizer_city,
            "address": organizer_address,
            "is_organizer": True
        }
    })


def join_room(room_code, body):
    room_code = validate_room_code(room_code)

    body["room_code"] = room_code
    participant = validate_join_room(body)

    city = str(participant.get("city") or body.get("city") or "").strip()
    if not city:
        raise ValueError("City is required to join a room.")

    address = str(participant.get("address") or body.get("address") or "").strip()
    if not address:
        raise ValueError("Delivery address is required to join a room.")

    user_id = str(body.get("user_id") or "").strip()

    room = get_item(f"ROOM#{participant['room_code']}", "METADATA")

    if room is None:
        return create_response(404, {
            "success": False,
            "message": "Room not found. Check your invitation code."
        })

    existing_items = query_room(participant["room_code"])
    for item in existing_items:
        if item.get("SK", "").startswith("PARTICIPANT#"):
            same_user = user_id and item.get("user_id") == user_id
            same_name = (
                (not user_id or not item.get("user_id"))
                and item.get("participant_name", "").strip().lower()
                == participant["participant_name"].strip().lower()
            )
            if same_user or same_name:
                if user_id and not item.get("user_id"):
                    update_item(
                        pk=item["PK"],
                        sk=item["SK"],
                        update_expression="SET user_id = :uid",
                        expression_values={":uid": user_id}
                    )

                return create_response(200, {
                    "success": True,
                    "already_joined": True,
                    "message": "Welcome back! You are already in this room.",
                    "participant": {
                        "participant_id": item.get("participant_id"),
                        "participant_name": item.get("participant_name"),
                        "city": item.get("city", ""),
                        "address": item.get("address", ""),
                        "is_organizer": item.get("is_organizer", False)
                    },
                    "room": {
                        "room_code": participant["room_code"],
                        "room_name": room["room_name"],
                        "status": room["status"]
                    }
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
        "user_id": user_id,
        "participant_id": participant_id,
        "participant_name": participant["participant_name"],
        "city": city,
        "address": address,
        "is_organizer": False,
        "wishlist_items": [None] * 10,
        "wishlist_count": 0,
        "wishlist_completed": False,
        "exclusions": [],
        "joined_at": datetime.now(timezone.utc).isoformat()
    }

    save_item(participant_item)

    return create_response(201, {
        "success": True,
        "message": "You joined the Secret Santa room successfully!",
        "participant": {
            "participant_id": participant_id,
            "participant_name": participant["participant_name"],
            "city": city,
            "address": address,
            "is_organizer": False
        },
        "room": {
            "room_code": participant["room_code"],
            "room_name": room["room_name"],
            "status": room["status"]
        }
    })


def get_room(room_code):
    room_code = validate_room_code(room_code)
    items = query_room(room_code)

    if not items:
        return create_response(404, {
            "success": False,
            "message": "Room not found."
        })

    room_metadata = None
    participants = []

    for item in items:
        sk = item.get("SK", "")
        if sk == "METADATA":
            room_metadata = item
        elif sk.startswith("PARTICIPANT#"):
            participants.append({
                "user_id": item.get("user_id", ""),
                "participant_id": item.get("participant_id"),
                "participant_name": item.get("participant_name"),
                "city": item.get("city", ""),
                "address": item.get("address", ""),
                "is_organizer": item.get("is_organizer", False),
                "wishlist_items": item.get("wishlist_items", [None] * 10),
                "wishlist_count": item.get("wishlist_count", 0),
                "wishlist_completed": item.get("wishlist_completed", False),
                "exclusions": item.get("exclusions", []),
                "joined_at": item.get("joined_at")
            })

    if not room_metadata:
        return create_response(404, {
            "success": False,
            "message": "Room metadata not found."
        })

    return create_response(200, {
        "success": True,
        "room": {
            "room_id": room_metadata.get("room_id"),
            "room_code": room_metadata.get("room_code"),
            "room_name": room_metadata.get("room_name"),
            "organizer_id": room_metadata.get("organizer_id"),
            "organizer_name": room_metadata.get("organizer_name"),
            "budget": room_metadata.get("budget"),
            "currency": room_metadata.get("currency"),
            "reveal_date": room_metadata.get("reveal_date"),
            "note": room_metadata.get("note", ""),
            "status": room_metadata.get("status", "OPEN"),
            "created_at": room_metadata.get("created_at"),
            "participants": participants
        }
    })


def update_wishlist(room_code, participant_id, body):
    room_code = validate_room_code(room_code)
    if not participant_id:
        raise ValueError("Participant ID is required.")

    room = get_item(f"ROOM#{room_code}", "METADATA")
    if room is None:
        return create_response(404, {
            "success": False,
            "message": "Room not found."
        })

    participant = get_item(f"ROOM#{room_code}", f"PARTICIPANT#{participant_id}")
    if participant is None:
        return create_response(404, {
            "success": False,
            "message": "Participant not found."
        })

    items = body.get("items")
    if not isinstance(items, list) or len(items) > 10:
        raise ValueError("Wishlist items must be a list of up to 10 slots.")

    seen_names = set()
    for item in items:
        if item is not None:
            if not isinstance(item, dict):
                raise ValueError("Each wishlist item must be an object.")
            name = str(item.get("name") or "").strip()
            if not name:
                raise ValueError("Each filled wishlist slot must include a gift name.")
            normalized = name.lower()
            if normalized in seen_names:
                raise ValueError(f"Duplicate wishlist item '{name}' is not allowed. Each gift must be unique.")
            seen_names.add(normalized)

    filled_count = sum(1 for item in items if item is not None)
    completed = bool(body.get("completed", False))

    if completed and filled_count < 4:
        raise ValueError(
            f"Please fill at least 4 gift boxes before completing your wishlist ({filled_count}/4 filled)."
        )

    updated = update_item(
        pk=f"ROOM#{room_code}",
        sk=f"PARTICIPANT#{participant_id}",
        update_expression="SET wishlist_items = :items, wishlist_count = :cnt, wishlist_completed = :done",
        expression_values={
            ":items": items,
            ":cnt": filled_count,
            ":done": completed and filled_count >= 4
        }
    )

    return create_response(200, {
        "success": True,
        "message": "Wishlist updated successfully!",
        "wishlist": {
            "items": updated.get("wishlist_items", items),
            "wishlist_count": updated.get("wishlist_count", filled_count),
            "wishlist_completed": updated.get("wishlist_completed", completed)
        }
    })


def update_exclusions(room_code, participant_id, body):
    room_code = validate_room_code(room_code)
    if not participant_id:
        raise ValueError("Participant ID is required.")

    room = get_item(f"ROOM#{room_code}", "METADATA")
    if room is None:
        return create_response(404, {
            "success": False,
            "message": "Room not found."
        })

    if room.get("status") == "DRAWN":
        return create_response(409, {
            "success": False,
            "message": "Exclusions cannot be changed after the draw."
        })

    participant = get_item(f"ROOM#{room_code}", f"PARTICIPANT#{participant_id}")
    if participant is None:
        return create_response(404, {
            "success": False,
            "message": "Participant not found."
        })

    exclusions = body.get("exclusions", [])
    if not isinstance(exclusions, list):
        raise ValueError("Exclusions must be a list of participant IDs.")

    clean_exclusions = [str(eid) for eid in exclusions if str(eid) != str(participant_id)]

    updated = update_item(
        pk=f"ROOM#{room_code}",
        sk=f"PARTICIPANT#{participant_id}",
        update_expression="SET exclusions = :ex",
        expression_values={":ex": clean_exclusions}
    )

    return create_response(200, {
        "success": True,
        "message": "Exclusions saved successfully!",
        "exclusions": updated.get("exclusions", clean_exclusions)
    })


def _compute_assignments(participants):
    """Randomized backtracking Secret Santa draw respecting directional exclusions."""
    if len(participants) < 2:
        return None

    givers = sorted(
        participants,
        key=lambda p: len(p.get("exclusions", [])),
        reverse=True
    )

    used_receivers = set()
    assignment = {}

    def backtrack(index):
        if index == len(givers):
            return True

        giver = givers[index]
        giver_id = giver["participant_id"]
        excluded = set(giver.get("exclusions", []))

        candidates = [
            p["participant_id"]
            for p in participants
            if p["participant_id"] != giver_id
            and p["participant_id"] not in excluded
            and p["participant_id"] not in used_receivers
        ]
        random.shuffle(candidates)

        for candidate_id in candidates:
            assignment[giver_id] = candidate_id
            used_receivers.add(candidate_id)

            if backtrack(index + 1):
                return True

            del assignment[giver_id]
            used_receivers.remove(candidate_id)

        return False

    return assignment if backtrack(0) else None


def run_draw(room_code, body):
    room_code = validate_room_code(room_code)
    items = query_room(room_code)

    if not items:
        return create_response(404, {
            "success": False,
            "message": "Room not found."
        })

    room_metadata = None
    participants = []

    for item in items:
        sk = item.get("SK", "")
        if sk == "METADATA":
            room_metadata = item
        elif sk.startswith("PARTICIPANT#"):
            participants.append(item)

    if not room_metadata:
        return create_response(404, {
            "success": False,
            "message": "Room metadata not found."
        })

    if room_metadata.get("status") == "DRAWN":
        return create_response(409, {
            "success": False,
            "message": "The Secret Santa draw has already been completed for this room."
        })

    requester_id = str(body.get("organizer_id") or "").strip()
    if requester_id and requester_id != room_metadata.get("organizer_id"):
        return create_response(403, {
            "success": False,
            "message": "Only the room organizer can start the Secret Santa draw."
        })

    if len(participants) < 2:
        raise ValueError("At least 2 participants must join the room before starting the draw.")

    incomplete = [
        p.get("participant_name", "Unknown")
        for p in participants
        if not p.get("wishlist_completed") or int(p.get("wishlist_count", 0)) < 4
    ]
    if incomplete:
        raise ValueError(
            f"Every participant must complete at least 4 wishlist items before the draw. Waiting on: {', '.join(incomplete)}."
        )

    assignments = _compute_assignments(participants)
    if not assignments:
        raise ValueError(
            "No valid Secret Santa assignment is possible with the current exclusions. Please review exclusions and try again."
        )

    update_item(
        pk=f"ROOM#{room_code}",
        sk="METADATA",
        update_expression="SET #st = :st, assignments = :assign, drawn_at = :drawn_at",
        expression_values={
            ":st": "DRAWN",
            ":assign": assignments,
            ":drawn_at": datetime.now(timezone.utc).isoformat()
        },
        expression_names={"#st": "status"}
    )

    return create_response(200, {
        "success": True,
        "message": "Secret Santa draw completed!",
        "room_code": room_code,
        "status": "DRAWN"
    })


def get_match(room_code, participant_id):
    room_code = validate_room_code(room_code)
    if not participant_id:
        raise ValueError("Participant ID is required.")

    room = get_item(f"ROOM#{room_code}", "METADATA")
    if room is None:
        return create_response(404, {
            "success": False,
            "message": "Room not found."
        })

    if room.get("status") != "DRAWN":
        return create_response(409, {
            "success": False,
            "message": "The Secret Santa draw has not been completed yet."
        })

    assignments = room.get("assignments") or {}
    recipient_id = assignments.get(participant_id)
    if not recipient_id:
        return create_response(404, {
            "success": False,
            "message": "No match found for this participant."
        })

    recipient = get_item(f"ROOM#{room_code}", f"PARTICIPANT#{recipient_id}")
    if recipient is None:
        return create_response(404, {
            "success": False,
            "message": "Assigned recipient not found."
        })

    return create_response(200, {
        "success": True,
        "match": {
            "participant_id": recipient.get("participant_id"),
            "participant_name": recipient.get("participant_name"),
            "city": recipient.get("city", ""),
            "address": recipient.get("address", ""),
            "wishlist_items": [i for i in recipient.get("wishlist_items", []) if i is not None],
            "reveal_date": room.get("reveal_date")
        }
    })


def _find_santa_for_participant(assignments, participant_id):
    for giver_id, receiver_id in (assignments or {}).items():
        if receiver_id == participant_id:
            return giver_id
    return None


def _resolve_chat_thread(room, participant_id, direction):
    if room.get("status") != "DRAWN":
        raise ValueError("Anonymous messaging unlocks after the Secret Santa draw is completed.")

    assignments = room.get("assignments") or {}
    if participant_id not in assignments:
        raise ValueError("Participant is not part of this room's draw.")

    if direction == "to_giftee":
        giftee_id = assignments[participant_id]
        return participant_id, giftee_id, "giftee"
    if direction == "from_santa":
        santa_id = _find_santa_for_participant(assignments, participant_id)
        if not santa_id:
            raise ValueError("Assigned Secret Santa not found.")
        return santa_id, participant_id, "santa"
    raise ValueError("Invalid chat direction. Use 'to_giftee' or 'from_santa'.")


def get_messages(room_code, participant_id, direction):
    room_code = validate_room_code(room_code)
    if not participant_id:
        raise ValueError("Participant ID is required.")

    room = get_item(f"ROOM#{room_code}", "METADATA")
    if room is None:
        return create_response(404, {"success": False, "message": "Room not found."})

    santa_id, giftee_id, role = _resolve_chat_thread(room, participant_id, direction)
    thread_prefix = f"MSG#{santa_id}#{giftee_id}#"

    items = query_room(room_code)
    messages = []
    for item in items:
        sk = item.get("SK", "")
        if sk.startswith(thread_prefix):
            sender_id = item.get("sender_id")
            is_mine = sender_id == participant_id
            messages.append({
                "message_id": item.get("message_id"),
                "sender_label": "You" if is_mine else ("Your Secret Santa" if role == "santa" else item.get("sender_name", "Giftee")),
                "is_mine": is_mine,
                "text": item.get("text", ""),
                "created_at": item.get("created_at", "")
            })

    messages.sort(key=lambda m: m["created_at"])

    other_participant = get_item(
        f"ROOM#{room_code}",
        f"PARTICIPANT#{giftee_id if role == 'giftee' else santa_id}"
    )
    peer_label = (
        other_participant.get("participant_name", "Your Giftee")
        if role == "giftee" and other_participant
        else "Your Secret Santa"
    )

    return create_response(200, {
        "success": True,
        "direction": direction,
        "peer_label": peer_label,
        "messages": messages
    })


def send_message(room_code, participant_id, body):
    room_code = validate_room_code(room_code)
    if not participant_id:
        raise ValueError("Participant ID is required.")

    direction = str(body.get("direction") or "to_giftee").strip()
    text = str(body.get("text") or "").strip()
    if not text:
        raise ValueError("Message cannot be empty.")
    if len(text) > 600:
        raise ValueError("Message must be 600 characters or fewer.")

    room = get_item(f"ROOM#{room_code}", "METADATA")
    if room is None:
        return create_response(404, {"success": False, "message": "Room not found."})

    sender = get_item(f"ROOM#{room_code}", f"PARTICIPANT#{participant_id}")
    if sender is None:
        return create_response(404, {"success": False, "message": "Participant not found."})

    santa_id, giftee_id, _ = _resolve_chat_thread(room, participant_id, direction)
    now_iso = datetime.now(timezone.utc).isoformat()
    msg_id = str(uuid.uuid4())
    safe_ts = now_iso.replace(":", "-")

    msg_item = {
        "PK": f"ROOM#{room_code}",
        "SK": f"MSG#{santa_id}#{giftee_id}#{safe_ts}#{msg_id[:8]}",
        "message_id": msg_id,
        "sender_id": participant_id,
        "sender_name": sender.get("participant_name", "Participant"),
        "text": text,
        "created_at": now_iso
    }
    save_item(msg_item)

    return create_response(201, {
        "success": True,
        "message": {
            "message_id": msg_id,
            "sender_label": "You",
            "is_mine": True,
            "text": text,
            "created_at": now_iso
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

        path_parameters = event.get("pathParameters") or {}
        query_params = event.get("queryStringParameters") or {}
        route_key = event.get("routeKey", "")
        path = (event.get("rawPath") or event.get("path", "")).rstrip("/")
        room_code = extract_room_code(path_parameters, path)
        participant_id = extract_participant_id(path_parameters, path)
        direction = str(query_params.get("direction") or "to_giftee").strip()

        body = parse_body(event) if method in ("POST", "PUT") else {}

        # POST /auth/register
        if method == "POST" and (
            route_key == "POST /auth/register" or path.endswith("/auth/register")
        ):
            return register_user(body)

        # POST /auth/login
        if method == "POST" and (
            route_key == "POST /auth/login" or path.endswith("/auth/login")
        ):
            return login_user(body)

        # POST /auth/verify-otp
        if method == "POST" and (
            route_key == "POST /auth/verify-otp" or path.endswith("/auth/verify-otp")
        ):
            return verify_otp(body)

        # POST /auth/resend-otp
        if method == "POST" and (
            route_key == "POST /auth/resend-otp" or path.endswith("/auth/resend-otp")
        ):
            return resend_otp(body)

        # POST /auth/forgot-password
        if method == "POST" and (
            route_key == "POST /auth/forgot-password" or path.endswith("/auth/forgot-password")
        ):
            return forgot_password(body)

        # POST /auth/confirm-forgot-password
        if method == "POST" and (
            route_key == "POST /auth/confirm-forgot-password" or path.endswith("/auth/confirm-forgot-password")
        ):
            return confirm_forgot_password(body)

        # PUT /auth/profile
        if method == "PUT" and (
            route_key == "PUT /auth/profile" or path.endswith("/auth/profile")
        ):
            return update_profile(body)

        # POST /rooms
        if method == "POST" and (route_key == "POST /rooms" or path.endswith("/rooms")):
            return create_room(body)

        # POST /rooms/{room_code}/join
        if method == "POST" and (
            route_key == "POST /rooms/{room_code}/join"
            or (path.endswith("/join") and room_code)
        ):
            return join_room(room_code, body)

        # GET /rooms/{room_code}
        if method == "GET" and (
            route_key == "GET /rooms/{room_code}"
            or (room_code and path.endswith(f"/rooms/{room_code}"))
        ):
            return get_room(room_code)

        # PUT /rooms/{room_code}/participants/{participant_id}/wishlist
        if method == "PUT" and (
            route_key == "PUT /rooms/{room_code}/participants/{participant_id}/wishlist"
            or (room_code and participant_id and path.endswith("/wishlist"))
        ):
            return update_wishlist(room_code, participant_id, body)

        # PUT /rooms/{room_code}/participants/{participant_id}/exclusions
        if method == "PUT" and (
            route_key == "PUT /rooms/{room_code}/participants/{participant_id}/exclusions"
            or (room_code and participant_id and path.endswith("/exclusions"))
        ):
            return update_exclusions(room_code, participant_id, body)

        # POST /rooms/{room_code}/draw
        if method == "POST" and (
            route_key == "POST /rooms/{room_code}/draw"
            or (room_code and path.endswith("/draw"))
        ):
            return run_draw(room_code, body)

        # GET /rooms/{room_code}/participants/{participant_id}/match
        if method == "GET" and (
            route_key == "GET /rooms/{room_code}/participants/{participant_id}/match"
            or (room_code and participant_id and path.endswith("/match"))
        ):
            return get_match(room_code, participant_id)

        # GET /rooms/{room_code}/participants/{participant_id}/messages
        if method == "GET" and (
            route_key == "GET /rooms/{room_code}/participants/{participant_id}/messages"
            or (room_code and participant_id and path.endswith("/messages"))
        ):
            return get_messages(room_code, participant_id, direction)

        # POST /rooms/{room_code}/participants/{participant_id}/messages
        if method == "POST" and (
            route_key == "POST /rooms/{room_code}/participants/{participant_id}/messages"
            or (room_code and participant_id and path.endswith("/messages"))
        ):
            return send_message(room_code, participant_id, body)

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
