"""
db.py

DynamoDB database operations for Secret Santa.

Uses one DynamoDB table:
SecretSantaData

Partition key: PK
Sort key: SK
"""

import os
import boto3
from botocore.exceptions import ClientError


# --------------------------------------------------
# CONFIGURATION
# --------------------------------------------------

TABLE_NAME = os.environ.get(
    "DYNAMODB_TABLE",
    "SecretSantaData"
)

AWS_REGION = os.environ.get(
    "AWS_REGION",
    "ap-southeast-2"
)


# --------------------------------------------------
# DATABASE CONNECTION
# --------------------------------------------------

_table = None


def get_table():
    """Connect to the Secret Santa DynamoDB table (cached across warm invocations)."""
    global _table
    if _table is None:
        dynamodb = boto3.resource(
            "dynamodb",
            region_name=AWS_REGION
        )
        _table = dynamodb.Table(TABLE_NAME)
    return _table


# --------------------------------------------------
# CREATE / SAVE ITEM
# --------------------------------------------------

def save_item(item):
    """Save an item to DynamoDB."""

    try:
        table = get_table()
        table.put_item(Item=item)
        return True

    except ClientError as error:
        print("DynamoDB save error:", error.response["Error"]["Code"])
        raise


# --------------------------------------------------
# GET SINGLE ITEM
# --------------------------------------------------

def get_item(pk, sk):
    """Retrieve one item using its primary keys."""

    try:
        table = get_table()

        response = table.get_item(
            Key={
                "PK": pk,
                "SK": sk
            }
        )

        return response.get("Item")

    except ClientError as error:
        print("DynamoDB read error:", error.response["Error"]["Code"])
        raise


# --------------------------------------------------
# GET ITEMS BY PARTITION KEY
# --------------------------------------------------

def get_items_by_partition(pk):
    """Retrieve all items belonging to a partition key."""

    try:
        table = get_table()

        response = table.query(
            KeyConditionExpression="#pk = :pk",
            ExpressionAttributeNames={
                "#pk": "PK"
            },
            ExpressionAttributeValues={
                ":pk": pk
            }
        )

        items = response.get("Items", [])

        while "LastEvaluatedKey" in response:
            response = table.query(
                KeyConditionExpression="#pk = :pk",
                ExpressionAttributeNames={
                    "#pk": "PK"
                },
                ExpressionAttributeValues={
                    ":pk": pk
                },
                ExclusiveStartKey=response["LastEvaluatedKey"]
            )

            items.extend(response.get("Items", []))

        return items

    except ClientError as error:
        print("DynamoDB query error:", error.response["Error"]["Code"])
        raise


def query_room(room_code):
    """Retrieve room metadata and all participants for a room code."""
    return get_items_by_partition(f"ROOM#{room_code}")

# --------------------------------------------------
# UPDATE ITEM
# --------------------------------------------------

def update_item(pk, sk, update_expression,
                expression_values,
                expression_names=None):
    """Update attributes of an existing item."""

    try:
        table = get_table()

        arguments = {
            "Key": {
                "PK": pk,
                "SK": sk
            },
            "UpdateExpression": update_expression,
            "ExpressionAttributeValues": expression_values,
            "ReturnValues": "ALL_NEW"
        }

        if expression_names:
            arguments["ExpressionAttributeNames"] = expression_names

        response = table.update_item(**arguments)

        return response.get("Attributes")

    except ClientError as error:
        print("DynamoDB update error:", error.response["Error"]["Code"])
        raise


# --------------------------------------------------
# DELETE ITEM
# --------------------------------------------------

def delete_item(pk, sk):
    """Delete an item using its primary keys."""

    try:
        table = get_table()

        table.delete_item(
            Key={
                "PK": pk,
                "SK": sk
            }
        )

        return True

    except ClientError as error:
        print("DynamoDB delete error:", error.response["Error"]["Code"])
        raise
