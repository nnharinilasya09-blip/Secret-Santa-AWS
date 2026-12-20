# Secret Santa – System Architecture

## 1. Project Overview

Secret Santa is a web-based application designed to simplify the organization of Secret Santa gift exchanges.

Users can register, create or join gift rooms, manage wishlists, configure exclusions, participate in randomized Secret Santa matching, and exchange anonymous messages.

## 2. Technology Stack

 Frontend -- HTML, CSS, JavaScript 
 Backend -- Python 
 API Management -- Amazon API Gateway 
 Serverless Compute -- AWS Lambda 
 Database -- Amazon DynamoDB 
 Version Control -- Git and GitHub 

## 3. High-Level Architecture


                 USER
                  |
                  v
          FRONTEND APPLICATION
            HTML / CSS / JS
                  |
                  v
           AMAZON API GATEWAY
                  |
                  v
             AWS LAMBDA
             Python Logic
                  |
          +-------+-------+
          |       |       |
          v       v       v
       AUTH    ROOM     MATCHING
       LOGIC   LOGIC     LOGIC
          |       |       |
          +-------+-------+
                  |
                  v
               AMAZON
              DYNAMODB
                  |
                  v
          STORED APPLICATION
                DATA


## 4. Frontend Layer

The frontend provides the user interface and communicates with the backend through API requests.

Main application features include:

- User registration and login.
- OTP verification and password recovery.
- Profile management.
- Secret Santa room creation.
- Joining existing rooms.
- Room dashboard and participant management.
- Wishlist management.
- Participant exclusions.
- Secret Santa draw and matching.
- Anonymous messaging.

## 5. Backend Layer

AWS Lambda executes Python backend logic when API Gateway receives a request.

The backend is responsible for:

- Processing authentication requests.
- Validating user input.
- Creating and managing rooms.
- Managing participants.
- Saving wishlists and exclusions.
- Generating Secret Santa assignments.
- Handling anonymous messages.
- Reading and updating DynamoDB records.

## 6. Database Layer

Amazon DynamoDB is used as the application's NoSQL database.

**Table:** `SecretSantaData`

The table uses:

- Partition Key: `PK` (String)
- Sort Key: `SK` (String)

The room metadata record uses the following key structure:

PK = ROOM#<room_code>
SK = METADATA


This structure identifies room metadata records. Other item types may use additional key patterns according to their implementation.

## 7. API Communication

The frontend sends HTTP requests to Amazon API Gateway.

API Gateway forwards requests to the configured Lambda integration. Lambda executes the relevant operation and communicates with DynamoDB when data needs to be read or stored.

The backend returns a JSON response to the frontend.

## 8. Secret Santa Matching

The matching component uses a randomized backtracking approach to generate assignments while respecting participant exclusions.

The intended matching rules are:

- A participant cannot be assigned to themselves.
- Each participant gives one gift.
- Each participant receives one gift.
- Exclusions must be respected.
- An impossible matching configuration should be rejected.

## 9. Deployment

The backend is deployed as an AWS Lambda function.

Amazon API Gateway exposes HTTP endpoints for frontend-backend communication, while DynamoDB provides persistent data storage.

The project source code is maintained using Git and GitHub.

## 10. Future Improvements

- Stronger authentication and session management.
- Improved input validation and error handling.
- More detailed monitoring and logging.
- Automated testing of API endpoints.
- Enhanced privacy and access controls for messages and assignments.
- Improved scalability and production deployment practices.