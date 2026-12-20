# Secret Santa – Hackathon Demo Script

## 1. Introduction

Hello everyone!

We are presenting **Secret Santa**, a web-based application that makes organizing Secret Santa gift exchanges easier, more interactive, and more enjoyable.

Our goal is to simplify the entire process, from creating a gift room to assigning Secret Santa partners.

## 2. Problem Statement

Traditional Secret Santa activities often involve manually collecting participant details, managing gift preferences, organizing random assignments, and communicating anonymously.

This can become difficult when multiple participants are involved.

Secret Santa brings these activities together in one application.

## 3. Application Demonstration

### Step 1: Landing Page

Start by showing the Secret Santa landing page.

Explain the application's purpose and introduce the main features.

### Step 2: User Authentication

Demonstrate the user registration and login process.

Show the OTP verification and password recovery features where available.

### Step 3: Create a Room

Demonstrate how an organizer creates a Secret Santa room.

Show the room configuration, including:

- Room name.
- Organizer name.
- Gift budget.
- Currency.
- Reveal date.
- Optional room note.

Explain how the application generates a room invitation code.

### Step 4: Join a Room

Demonstrate how another participant joins using the invitation code.

Show the participant details and room dashboard.

### Step 5: Wishlist Management

Show how participants can create and update their wishlists.

Explain how wishlists help participants communicate their gift preferences.

### Step 6: Exclusions

Demonstrate the exclusion feature.

Explain how participants can specify people they should not be assigned to.

### Step 7: Secret Santa Matching

Demonstrate the Secret Santa draw.

Explain that the matching algorithm uses randomized backtracking and considers participant exclusions when generating assignments.

### Step 8: Anonymous Messaging

Demonstrate the anonymous messaging feature.

Explain how participants can communicate through the application's messaging functionality without revealing the Secret Santa identity through the message interface.

### Step 9: Room Dashboard

Show the room dashboard and summarize the available room information, participant details, and activity.

## 4. Technical Architecture

Our application uses:

- HTML, CSS, and JavaScript for the frontend.
- Python for backend logic.
- Amazon API Gateway for HTTP endpoints.
- AWS Lambda for serverless backend execution.
- Amazon DynamoDB for persistent data storage.

The frontend communicates with API Gateway, which invokes Lambda functions. Lambda processes requests and interacts with DynamoDB.

## 5. Key Highlights

- Serverless backend architecture.
- Room creation and invitation-based joining.
- User authentication and OTP-related workflows.
- Wishlist and exclusion management.
- Randomized Secret Santa matching.
- Anonymous messaging.
- Persistent application data using DynamoDB.

## 6. Conclusion

Secret Santa aims to make gift exchanges more organized, convenient, and enjoyable.

By combining a simple frontend with AWS serverless services, we have developed an application that brings the important parts of a Secret Santa event into one place.

Thank you!!!