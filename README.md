#  Secret Santa
### Make Gifting Magical. Make Memories Anonymous.

**An intelligent, interactive Secret Santa platform that brings people together through personalized wishlists, smart gift matching, and anonymous messaging.**

Secret Santa is a web-based application designed to make organizing Secret Santa gift exchanges simple, engaging, and hassle-free. From creating private gift rooms to generating fair Secret Santa assignments, the platform brings the entire experience into one place.

Built with a lightweight frontend and an AWS-powered serverless backend, Secret Santa aims to make holiday gifting more organized, personalized, and memorable.

---

##  Project Overview

Organizing a Secret Santa event can become complicated when participants, gift preferences, budgets, and random assignments need to be managed manually.

Secret Santa addresses these challenges with a centralized platform where users can:

- Create and manage Secret Santa rooms.
- Invite friends and participants using a unique room code.
- Set gift budgets and reveal dates.
- Create personalized gift wishlists.
- Configure participant exclusions.
- Generate randomized Secret Santa assignments.
- Exchange anonymous messages.

Our goal is to transform a traditionally manual activity into a seamless digital experience.

---

##  Key Features

### 1. User Authentication
- User registration and login.
- OTP verification workflows.
- Password recovery functionality.
- Profile management.

### 2. Create and Join Gift Rooms
- Create a dedicated Secret Santa room.
- Configure the room name, organizer, budget, currency, and reveal date.
- Generate a unique invitation code.
- Allow participants to join using the room code.

### 3. Personalized Wishlists
- Participants can create and update their gift wishlists.
- Support for multiple gift preferences.
- Help Secret Santas choose gifts that participants actually want.

### 4. Smart Exclusion Management
- Participants can specify exclusion preferences.
- Matching logic considers exclusions when generating assignments.
- Helps avoid unwanted pairings.

### 5. Randomized Secret Santa Matching
- Randomized backtracking-based matching algorithm.
- Prevents self-assignment.
- Ensures each participant gives and receives one assignment.
- Considers exclusion constraints.
- Handles impossible matching configurations.

### 6. Anonymous Messaging
- Messaging functionality for participants.
- Enables communication through the application while keeping the Secret Santa experience anonymous.

### 7. Room Dashboard
- Centralized room information.
- Participant-related information.
- Wishlist and room activity visibility.
- Access to the application's main Secret Santa features.


##  AWS Architecture

Secret Santa uses AWS services to support its backend infrastructure.
|--------------------|-----------------------------------------------------------------------------|
| AWS Service        |                           Purpose                                           |
|--------------------|-----------------------------------------------------------------------------|  
| Amazon API Gateway | Exposes HTTP API endpoints and connects frontend requests to backend logic. |
| AWS Lambda         | Executes Python backend functions without managing servers.                 |
| Amazon DynamoDB    | Stores application data using a NoSQL database.                             |
|--------------------|-----------------------------------------------------------------------------|

 ## Architecture Flow


                 USERS
                   |
                   v
          SECRET SANTA FRONTEND
             HTML / CSS / JS
                   |
                   v
           AMAZON API GATEWAY
                   |
                   v
              AWS LAMBDA
              PYTHON BACKEND
                   |
          +--------+--------+
          |        |        |
          v        v        v
       AUTH     ROOM      MATCHING
       LOGIC    LOGIC      LOGIC
          |        |        |
          +--------+--------+
                   |
                   v
             AMAZON DYNAMODB
                   |
                   v
           PERSISTENT DATA


## Why AWS?

- **Serverless execution:** Lambda removes the need to manage backend servers.
- **API integration:** API Gateway provides HTTP endpoints for frontend-backend communication.
- **NoSQL storage:** DynamoDB supports flexible application data storage.
- **Scalability:** AWS services provide infrastructure that can scale as application usage grows.

---

##  Technology Stack


 Frontend -- HTML5, CSS3, JavaScript 
 Backend -- Python 
 API -- Amazon API Gateway (HTTP API) 
 Compute -- AWS Lambda 
 Database -- Amazon DynamoDB 
 Testing -- Python, Pytest 
 Version Control -- Git, GitHub 
 Development Environment -- Visual Studio Code 

---

##  Project Structure

Secret-Santa/
│
├── frontend/
│   ├── index.html
│   ├── style.css
│   ├── app.js
│   └── config.js
│
├── backend/
│   ├── lambda_function.py
│   ├── santa_matcher.py
│   ├── db.py
│   ├── validators.py
│   └── requirements.txt
│
├── tests/
│    |__ test_matcher.py
│   
│
├── docs/
│   ├── api-contract.md
│   ├── architecture.md
│   └── demo-script.md
│
├── .gitignore
└── README.md

##  Getting Started

Follow these steps to run the project locally.

### Prerequisites

Make sure you have:

- Python installed.
- Visual Studio Code or another code editor.
- Git installed.
- A modern web browser.
- Access to the configured AWS backend for live API functionality.

### 1. Clone the Repository

git clone https://github.com/nnharinilasya09-blip/Secret-Santa-AWS.git


### 2. Navigate to the Project


cd Secret-Santa

### 3. Configure the Frontend

Open:


frontend/config.js


Configure the API base URL to point to your deployed API Gateway endpoint.


const API_BASE_URL ="https://8d0npfgnka.execute-api.ap-southeast-2.amazonaws.com";


### 4. Run the Frontend

Open `frontend/index.html` in your browser or use the Live Server extension in Visual Studio Code.

### 5. Backend Deployment

The backend is designed to run using AWS Lambda.

To deploy your own backend:

1. Create an AWS Lambda function with the required Python runtime.
2. Configure the required execution permissions.
3. Create the DynamoDB table.
4. Configure the `DYNAMODB_TABLE` environment variable.
5. Upload the backend deployment package.
6. Configure API Gateway routes and Lambda integrations.
7. Update the frontend API configuration.

Refer to the documentation in the `docs/` directory for additional technical details.

---

##  Testing

The project includes tests for the Secret Santa matching algorithm.

Run the matching tests using:

python -m pytest tests/test_matcher.py -v


The matching tests cover:

- Valid Secret Santa assignments.
- Unique giver and recipient assignments.
- Minimum participant requirements.
- Impossible exclusion configurations.
- Duplicate participant identifiers.


##  Security Considerations

- Backend operations are handled through AWS Lambda.
- Input validation is performed on backend requests.
- AWS permissions should follow the principle of least privilege.
- Sensitive credentials and configuration secrets should never be committed to GitHub.
- Authentication, participant privacy, and message access should be protected through appropriate authorization checks.

---

##  Future Enhancements

Potential improvements include:

- AI-powered personalized gift recommendations.
- Enhanced gift discovery and filtering.
- Gift delivery tracking.
- Advanced participant management.
- Improved notification workflows.
- Stronger authentication and authorization.
- Expanded automated testing and monitoring.

---

##  Team

Project: Secret Santa

Hackathon: AWS Winter Hackathon

Team Size: 2 Members

Development Approach: Collaborative frontend and backend development using GitHub.

---

## Our Vision

We believe gifting should be about excitement, connection, and creating memories—not complicated organization.

Secret Santa brings the magic of anonymous gifting into a simple digital experience, powered by modern cloud technology.

Let's make every gift a surprise and every Christmas memorable!!

---

*Developed with love and powered by AWS.*
