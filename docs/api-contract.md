# Secret Santa API Contract

## 1. Overview

The Secret Santa application uses an AWS-backed REST API to manage user authentication, profiles, gift rooms, participants, wishlists, exclusions, Secret Santa matching, and anonymous messages.

**Base URL**
https://8d0npfgnka.execute-api.ap-southeast-2.amazonaws.com

AWS Region: ap-southeast-2 (Sydney)  
Backend: AWS Lambda (Python)  
API Management: Amazon API Gateway (HTTP API)  
Database: Amazon DynamoDB

All request and response bodies use JSON .

## 2. Authentication Endpoints
|--------------------------------------------------------------------|
|Method|             Endpoint           | Purpose                    |
|------|--------------------------------|----------------------------|
| POST | `/auth/register`               | Register a new user        |
| POST | `/auth/login`                  | Authenticate a user        |
| POST | `/auth/verify-otp`             | Verify an OTP              |
| POST | `/auth/resend-otp`             | Resend an OTP              |
| POST | `/auth/forgot-password`        | Initiate password recovery |
| POST | `/auth/confirm-forgot-password`| Confirm password recovery  |
|--------------------------------------------------------------------|
## 3. Profile Endpoint
 Method ---- PUT
 Endpoint ---- `/profile`
 Purpose ---- Update user profile information
## 4. Room Management
|-----------------------------------------------------------------|
| Method |    Endpoint    |          Purpose                      |
|--------|----------------|---------------------------------------|
| POST   | `/rooms`       | Create a Secret Santa room            |
| GET    | `/{room_code}` | Retrieve room information             |
| POST   | `/join`        | Join a room using its invitation code |
|--------|----------------|---------------------------------------|

## 5. Participants

 Method --- Not confirmed
 Endpoint --- `/participants/{participant_id}`
 Purpose --- Participant-related operation 

## 6. Wishlist and Exclusions

|--------|---------------|----------------------------------------|
| Method | Endpoint      | Purpose                                |
|--------|---------------|----------------------------------------|
| PUT    | `/wishlist`   | Add or update a participant's wishlist |
| PUT    | `/exclusions` | Add or update participant exclusions   |
|--------|---------------|----------------------------------------|

## 7. Secret Santa Matching and Draw

|---------------------------------------------------|
| Method | Endpoint |          Purpose              |
|--------|----------|-------------------------------|
| GET    | `/match` | Retrieve matching information |
| POST   | `/draw`  | Run the Secret Santa draw     |
|--------|----------|-------------------------------|

## 8. Anonymous Messaging
|--------|-------------|-------------------|
| Method | Endpoint    |   Purpose         |
|--------|-------------|-------------------|         
| GET    | `/messages` | Retrieve messages |
| POST   | `/messages` | Send a message    |
|--------|-------------|-------------------|
## 9. Request and Response Format

Requests and responses use JSON.

Example room creation request:

```json
{
  "room_name": "Christmas 2026",
  "organizer_name": "Alex",
  "budget": 1000,
  "currency": "INR",
  "reveal_date": "2026-12-25",
  "note": "Let's make this Christmas special!"
}
```

Example successful room creation response:

```json
{
  "success": true,
  "message": "Room created successfully",
  "room_code": "SANTA-ABCDE"
}
```

The example values are illustrative. Actual response fields depend on the deployed Lambda implementation.

## 10. HTTP Status Codes

| Status | Meaning |
|---|---|
| 200 | Request successful |
| 201 | Resource created successfully |
| 400 | Invalid request |
| 404 | Resource not found |
| 405 | Method not allowed |
| 500 | Internal server error |

## 11. Implementation Notes

- API Gateway routes requests to AWS Lambda.
- Lambda processes requests and performs application logic.
- DynamoDB stores application data.
- The frontend communicates with the backend using HTTP requests.
- Route paths and methods should be kept synchronized with the deployed API Gateway configuration.

