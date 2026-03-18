# A2A Server for AWS Lex Bot

This is an Agent-to-Agent (A2A) server that provides a REST API interface to interact with an AWS Lex V2 bot.

## Features

- Express.js REST API server
- AWS Lex V2 integration
- **JSON-RPC 2.0 protocol support** (for A2A clients like a2ainspector)
- **REST API support** (for simple integrations)
- Agent Card discovery endpoint (A2A protocol)
- CORS enabled for cross-origin requests
- Health check endpoint
- Session management support
- Proxy-aware (ngrok, AWS ELB, etc.)
- Error handling and logging

## Prerequisites

- Node.js 18 or higher
- An AWS account with Lex V2 bot configured
- AWS credentials with permissions to invoke Lex bot

## Setup

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

Create a `.env` file in the root directory (copy from `.env.example`):

```bash
cp .env.example .env
```

Edit the `.env` file with your AWS and Lex bot details:

```env
AWS_REGION=us-east-1
AWS_ACCESS_KEY_ID=your_access_key_here
AWS_SECRET_ACCESS_KEY=your_secret_key_here

LEX_BOT_ID=your_bot_id_here
LEX_BOT_ALIAS_ID=your_bot_alias_id_here
LEX_LOCALE_ID=en_US

PORT=3000
```

### 3. Get Your Lex Bot Details

To find your Lex bot configuration:

1. Go to AWS Console → Amazon Lex
2. Select your bot
3. **Bot ID**: Found in the bot settings
4. **Bot Alias ID**: Go to "Aliases" tab (e.g., `TSTALIASID` for test alias)
5. **Locale ID**: Language/locale configured for your bot (e.g., `en_US`)

### 4. Configure AWS Credentials

You can configure AWS credentials in multiple ways:

**Option 1: Environment Variables** (already in `.env`)
```env
AWS_ACCESS_KEY_ID=your_access_key
AWS_SECRET_ACCESS_KEY=your_secret_key
AWS_REGION=us-east-1
```

**Option 2: AWS CLI Configuration**
```bash
aws configure
```

**Option 3: IAM Role** (if running on EC2/ECS)

## Running the Server

### Development Mode
```bash
npm run dev
```

### Production Mode
```bash
npm start
```

The server will start on `http://localhost:3000` (or the port specified in `.env`).

### Using with ngrok or Proxies

The server is configured to work behind proxies (ngrok, AWS ELB, etc.) and will automatically detect HTTPS connections. The Agent Card endpoints will return the correct HTTPS URLs when accessed through a proxy.

```bash
# Example with ngrok
ngrok http 3000
# Use the HTTPS URL provided by ngrok
```

## API Endpoints

### GET /

Root endpoint that provides information about available endpoints.

**Response:**
```json
{
  "message": "A2A Server for AWS Lex Bot",
  "version": "1.0.0",
  "endpoints": {
    "agentCard": "https://your-server/.well-known/agent.json",
    "task": "https://your-server/a2a",
    "health": "https://your-server/health"
  },
  "usage": {
    "agentDiscovery": "GET https://your-server/.well-known/agent.json",
    "sendMessage": "POST https://your-server/a2a with JSON body: {\"text\": \"your message\"}"
  }
}
```

### POST /

Alternative task endpoint at root (for compatibility with some A2A clients that don't properly read `endpoints.task` from the Agent Card).

Behaves identically to `POST /a2a` - accepts the same request format and returns the same response.

### GET /.well-known/agent.json

Agent discovery endpoint (A2A protocol). Returns metadata about the agent's capabilities and endpoints.

**Response:**
```json
{
  "name": "AWS Lex Agent",
  "description": "An A2A agent powered by AWS Lex V2",
  "version": "1.0.0",
  "url": "http://localhost:3000",
  "provider": {
    "organization": "Your Organization",
    "url": "http://localhost:3000"
  },
  "defaultInputModes": ["text"],
  "defaultOutputModes": ["text"],
  "skills": [
    {
      "id": "conversational",
      "name": "conversational",
      "description": "Engage in natural language conversations",
      "tags": ["conversation", "chat", "help", "support"],
      "examples": [
        "Hello, how can you help me?",
        "I need assistance with my order"
      ]
    }
  ],
  "capabilities": {
    "streaming": false,
    "multimodal": false,
    "conversational": true
  },
  "api": "http://localhost:3000/a2a",
  "endpoints": {
    "task": "http://localhost:3000/a2a",
    "health": "http://localhost:3000/health"
  },
  "authentication": {
    "type": "none",
    "description": "No authentication required"
  },
  "metadata": {
    "botId": "your_bot_id",
    "region": "us-east-1",
    "locale": "en_US"
  }
}
```

### POST /a2a

Send a message to the Lex bot. Supports both REST and JSON-RPC 2.0 formats.

**REST Format Request:**
```json
{
  "text": "Hello, I need help",
  "conversationId": "optional-conversation-id",
  "userId": "optional-user-id"
}
```

**JSON-RPC 2.0 Format Request:**
```json
{
  "jsonrpc": "2.0",
  "id": "msg-123",
  "method": "message/send",
  "params": {
    "message": {
      "kind": "message",
      "messageId": "uuid-here",
      "parts": [
        {
          "kind": "text",
          "text": "Hello, I need help"
        }
      ],
      "role": "user"
    },
    "configuration": {
      "acceptedOutputModes": ["text/plain"]
    }
  }
}
```

**Note:** The API accepts:
- Both `text` and `message` fields (REST format)
- JSON-RPC 2.0 format with `params.message.parts[].text`

**REST Format Response:**
```json
{
  "conversationId": "conversation-123",
  "messages": [
    {
      "role": "assistant",
      "text": "Hello! How can I help you today?"
    }
  ],
  "raw": {
    "sessionState": { /* Lex session state for debugging */ }
  }
}
```

**JSON-RPC 2.0 Format Response:**
```json
{
  "jsonrpc": "2.0",
  "id": "msg-123",
  "result": {
    "contextId": "uuid-here",
    "id": "task-1234567890-abc123",
    "kind": "task",
    "status": {
      "state": "completed"
    },
    "messageId": "msg-1234567890-xyz789",
    "parts": [
      {
        "kind": "text",
        "text": "Hello! How can I help you today?"
      }
    ],
    "role": "agent"
  }
}
```

**Error Response (REST):**
```json
{
  "error": "Missing text or message field",
  "received": { /* the actual request body received */ }
}
```

**Error Response (JSON-RPC 2.0):**
```json
{
  "jsonrpc": "2.0",
  "id": "msg-123",
  "error": {
    "code": -32602,
    "message": "No text part found in message"
  }
}
```

### GET /health

Health check endpoint.

**Response:**
```
ok
```

## Agent Discovery (A2A Protocol)

This server implements the A2A protocol's agent discovery mechanism via the Agent Card. Clients can discover your agent's capabilities by accessing:

```bash
curl http://localhost:3000/.well-known/agent-card.json
```

The Agent Card provides:
- Agent name and description
- Available endpoints
- Capabilities (conversational, streaming, etc.)
- Authentication requirements
- Provider information

You can customize the Agent Card by setting these environment variables in your `.env` file:
- `AGENT_NAME` - Your agent's display name
- `AGENT_DESCRIPTION` - Description of what your agent does
- `PROVIDER_NAME` - Your organization name
- `PROVIDER_URL` - Your organization's website

To customize the **skills** section (examples of what your agent can do), edit the `skills` array in the `server.js` file within the `/.well-known/agent.json` endpoint. Each skill must have:
- `id`: Unique identifier for the skill
- `name`: Display name of the skill
- `description`: What the skill does
- `tags`: Array of keywords related to the skill
- `examples`: Array of example user queries

## Example Usage

### Using curl

```bash
curl -X POST http://localhost:3000/a2a \
  -H "Content-Type: application/json" \
  -d '{
    "text": "Hello",
    "userId": "user-123"
  }'
```

### Using JavaScript (fetch) - REST Format

```javascript
const response = await fetch('http://localhost:3000/a2a', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({
    text: 'I want to book a hotel',
    userId: 'user-456',
    conversationId: 'conv-789'
  })
});

const data = await response.json();
console.log(data.messages[0].text);
```

### Using JavaScript (fetch) - JSON-RPC 2.0 Format

```javascript
const response = await fetch('http://localhost:3000/a2a', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({
    jsonrpc: '2.0',
    id: 'msg-' + Date.now(),
    method: 'message/send',
    params: {
      message: {
        kind: 'message',
        messageId: crypto.randomUUID(),
        parts: [{
          kind: 'text',
          text: 'I want to book a hotel'
        }],
        role: 'user'
      }
    }
  })
});

const data = await response.json();
console.log(data.result.parts[0].text);
console.log('Task ID:', data.result.id);
console.log('Status:', data.result.status.state);
```

## Session Management

The server uses `sessionId` to maintain conversation context with Lex:

- If `conversationId` is provided, it's used as the session ID
- Otherwise, `userId` is used
- If neither is provided, defaults to `"default-session"`

Each unique session ID maintains separate conversation state in Lex.

## Error Handling

The server handles errors gracefully:

- **400 Bad Request**: Missing required fields (e.g., `text`)
- **500 Internal Server Error**: AWS Lex errors or server issues

All errors are logged to console and returned with details.

## AWS IAM Permissions Required

Ensure your AWS credentials have the following permissions:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "lex:RecognizeText"
      ],
      "Resource": "arn:aws:lex:*:*:bot-alias/*/*"
    }
  ]
}
```

## Deployment

### Deploy to AWS EC2/ECS

1. Set up environment variables in your deployment environment
2. Use IAM roles instead of access keys when possible
3. Configure security groups to allow traffic on your port
4. Consider using a process manager like PM2:

```bash
npm install -g pm2
pm2 start server.js --name a2a-lex-server
```

### Deploy to Heroku

```bash
heroku create your-app-name
heroku config:set AWS_REGION=us-east-1
heroku config:set LEX_BOT_ID=your_bot_id
# ... set other env vars
git push heroku main
```

### Deploy to AWS Lambda (with API Gateway)

You'll need to adapt the Express app to work with Lambda. Consider using `serverless-http`:

```bash
npm install serverless-http
```

## Troubleshooting

### "Missing text or message field" error
Ensure your request body includes either a `text` or `message` field. The server logs the actual request body received to help debug the issue. Check your server console output for:
```
POST /a2a - Request body: { ... }
```

### AWS Credentials error
- Verify your `.env` file has correct credentials
- Check AWS credentials have Lex permissions
- Ensure region matches your bot's region

### Bot not responding correctly
- Verify `LEX_BOT_ID`, `LEX_BOT_ALIAS_ID`, and `LEX_LOCALE_ID` are correct
- Check your Lex bot is published to the specified alias
- Test your bot directly in AWS Console first

## Security Notes

- **Never commit `.env` file** to version control
- Use IAM roles when deploying to AWS instead of access keys
- Consider adding rate limiting for production use
- Add authentication/authorization if exposing publicly
- Use HTTPS in production

## License

ISC

