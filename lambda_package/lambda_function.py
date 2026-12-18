
"""
Secret Santa - AWS Lambda API
Purpose: Validate room creation requests using validators.py
"""

import json

from validators import validate_create_room


def create_response(status_code, data):
    """Return a JSON response compatible with API Gateway HTTP API."""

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


def lambda_handler(event, context):
    """Main Lambda entry point."""

    try:
        # Get HTTP method (HTTP API payload format 2.0 or REST API)
        method = (
            event.get("requestContext", {})
            .get("http", {})
            .get("method")
            or event.get("httpMethod")
        )

        # Handle CORS preflight
        if method == "OPTIONS":
            return create_response(200, {
                "success": True,
                "message": "CORS preflight successful"
            })

        # Only allow POST for this validation endpoint
        if method != "POST":
            return create_response(405, {
                "success": False,
                "message": "Method not allowed. Use POST."
            })

        # Read the request body
        raw_body = event.get("body")

        if not raw_body:
            return create_response(400, {
                "success": False,
                "message": "Request body is required."
            })

        # Decode JSON body
        try:
            body = json.loads(raw_body)
        except (json.JSONDecodeError, TypeError):
            return create_response(400, {
                "success": False,
                "message": "Request body must contain valid JSON."
            })

        # Validate room details
        validated_data = validate_create_room(body)

        # Return validated data
        return create_response(200, {
            "success": True,
            "message": "Room details passed backend validation!",
            "validated_data": validated_data
        })

    except ValueError as error:
        # Expected validation errors
        return create_response(400, {
            "success": False,
            "message": str(error)
        })

    except Exception:
        # Do not expose internal exception details to users
        print("Unexpected error while validating room request.")

        return create_response(500, {
            "success": False,
            "message": "An internal server error occurred."
        })
