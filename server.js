import "dotenv/config";
import express from "express";
import cors from "cors";
import {
  LexRuntimeV2Client,
  RecognizeTextCommand,
} from "@aws-sdk/client-lex-runtime-v2";

const app = express();

// Trust proxy headers (important for ngrok, AWS ELB, etc.)
app.set("trust proxy", true);

app.use(cors());
app.use(express.json());

const lex = new LexRuntimeV2Client({ region: process.env.AWS_REGION });

app.post("/a2a", async (req, res) => {
  try {
    console.log("POST /a2a - Request body:", JSON.stringify(req.body, null, 2));

    // Check if this is a JSON-RPC 2.0 request (used by some A2A clients)
    if (req.body.jsonrpc === "2.0" && req.body.method === "message/send") {
      // Extract text from JSON-RPC format: params.message.parts[0].text
      const parts = req.body.params?.message?.parts || [];
      const textPart = parts.find((p) => p.kind === "text");
      const userText = textPart?.text;
      const messageId = req.body.params?.message?.messageId;

      if (!userText) {
        return res.json({
          jsonrpc: "2.0",
          id: req.body.id,
          error: {
            code: -32602,
            message: "No text part found in message",
          },
        });
      }

      // Call Lex bot
      const cmd = new RecognizeTextCommand({
        botId: process.env.LEX_BOT_ID,
        botAliasId: process.env.LEX_BOT_ALIAS_ID,
        localeId: process.env.LEX_LOCALE_ID,
        sessionId: messageId || "default-session",
        text: userText,
      });

      const out = await lex.send(cmd);
      const lexMessages = (out.messages || [])
        .map((m) => m?.content)
        .filter(Boolean);
      const replyText = lexMessages.length ? lexMessages.join("\n") : "…";

      // Return JSON-RPC 2.0 response with proper A2A Task structure
      const taskId = `task-${Date.now()}-${Math.random()
        .toString(36)
        .substring(7)}`;
      const responseMessageId = `msg-${Date.now()}-${Math.random()
        .toString(36)
        .substring(7)}`;
      return res.json({
        jsonrpc: "2.0",
        id: req.body.id,
        result: {
          // Task fields
          contextId: messageId || "default-context",
          id: taskId,
          kind: "task",
          status: {
            state: "completed",
          },
          // Message fields (flattened at result level)
          messageId: responseMessageId,
          parts: [
            {
              kind: "text",
              text: replyText,
            },
          ],
          role: "agent",
        },
      });
    }

    // Handle standard REST format
    const { conversationId, userId, text, message } = req.body || {};

    // Support both 'text' and 'message' fields for compatibility
    const userText = text || message;

    if (!userText) {
      console.log("Missing text/message field in request");
      return res.status(400).json({
        error: "Missing text or message field",
        received: req.body,
      });
    }

    const cmd = new RecognizeTextCommand({
      botId: process.env.LEX_BOT_ID,
      botAliasId: process.env.LEX_BOT_ALIAS_ID,
      localeId: process.env.LEX_LOCALE_ID, // e.g., en_US
      sessionId: conversationId || userId || "default-session",
      text: userText,
    });

    const out = await lex.send(cmd);

    const lexMessages = (out.messages || [])
      .map((m) => m?.content)
      .filter(Boolean);

    const replyText = lexMessages.length ? lexMessages.join("\n") : "…";

    return res.json({
      conversationId: conversationId || null,
      messages: [{ role: "assistant", text: replyText }],
      raw: { sessionState: out.sessionState }, // optional for debugging
    });
  } catch (e) {
    console.error(e);
    return res
      .status(500)
      .json({ error: "A2A server error", details: String(e) });
  }
});

// Agent Card endpoint - A2A protocol discovery
app.get("/.well-known/agent.json", (req, res) => {
  // Detect correct protocol (handles proxies like ngrok, AWS ELB, etc.)
  const protocol = req.get("x-forwarded-proto") || req.protocol;
  const baseUrl = `${protocol}://${req.get("host")}`;

  res.json({
    name: process.env.AGENT_NAME || "AWS Lex Agent",
    description:
      process.env.AGENT_DESCRIPTION || "An A2A agent powered by AWS Lex V2",
    version: "1.0.0",
    url: baseUrl,
    provider: {
      organization: process.env.PROVIDER_NAME || "Your Organization",
      url: process.env.PROVIDER_URL || baseUrl,
    },
    defaultInputModes: ["text"],
    defaultOutputModes: ["text"],
    skills: [
      {
        id: "conversational",
        name: "conversational",
        description: "Engage in natural language conversations",
        tags: ["conversation", "chat", "help", "support"],
        examples: [
          "Hello, how can you help me?",
          "I need assistance with my order",
        ],
      },
    ],
    capabilities: {
      streaming: false,
      multimodal: false,
      conversational: true,
    },
    api: `${baseUrl}/a2a`, // Some A2A clients look for this field
    endpoints: {
      task: `${baseUrl}/a2a`,
      health: `${baseUrl}/health`,
    },
    authentication: {
      type: "none",
      description: "No authentication required (configure as needed)",
    },
    metadata: {
      botId: process.env.LEX_BOT_ID || "configured",
      region: process.env.AWS_REGION || "us-east-1",
      locale: process.env.LEX_LOCALE_ID || "en_US",
    },
  });
});

// Alternative agent card endpoint (some specs use this variant)
app.get("/.well-known/agent-card.json", (req, res) => {
  // Redirect to the standard agent.json
  res.redirect(301, "/.well-known/agent.json");
});

// Root endpoint - helpful message for debugging
app.get("/", (req, res) => {
  const protocol = req.get("x-forwarded-proto") || req.protocol;
  const baseUrl = `${protocol}://${req.get("host")}`;

  res.json({
    message: "A2A Server for AWS Lex Bot",
    version: "1.0.0",
    endpoints: {
      agentCard: `${baseUrl}/.well-known/agent.json`,
      task: `${baseUrl}/a2a`,
      health: `${baseUrl}/health`,
    },
    usage: {
      agentDiscovery: `GET ${baseUrl}/.well-known/agent.json`,
      sendMessage: `POST ${baseUrl}/a2a with JSON body: {"text": "your message"}`,
    },
  });
});

// Handle POST to root - forward to /a2a endpoint
// Some A2A clients incorrectly POST to root instead of using endpoints.task
app.post("/", async (req, res) => {
  try {
    console.log("POST / - Request body:", JSON.stringify(req.body, null, 2));

    // Check if this is a JSON-RPC 2.0 request (used by some A2A clients)
    if (req.body.jsonrpc === "2.0" && req.body.method === "message/send") {
      // Extract text from JSON-RPC format: params.message.parts[0].text
      const parts = req.body.params?.message?.parts || [];
      const textPart = parts.find((p) => p.kind === "text");
      const userText = textPart?.text;
      const messageId = req.body.params?.message?.messageId;

      if (!userText) {
        return res.json({
          jsonrpc: "2.0",
          id: req.body.id,
          error: {
            code: -32602,
            message: "No text part found in message",
          },
        });
      }

      // Call Lex bot
      const cmd = new RecognizeTextCommand({
        botId: process.env.LEX_BOT_ID,
        botAliasId: process.env.LEX_BOT_ALIAS_ID,
        localeId: process.env.LEX_LOCALE_ID,
        sessionId: messageId || "default-session",
        text: userText,
      });

      const out = await lex.send(cmd);
      const lexMessages = (out.messages || [])
        .map((m) => m?.content)
        .filter(Boolean);
      const replyText = lexMessages.length ? lexMessages.join("\n") : "…";

      // Return JSON-RPC 2.0 response with proper A2A Task structure
      const taskId = `task-${Date.now()}-${Math.random()
        .toString(36)
        .substring(7)}`;
      const responseMessageId = `msg-${Date.now()}-${Math.random()
        .toString(36)
        .substring(7)}`;
      return res.json({
        jsonrpc: "2.0",
        id: req.body.id,
        result: {
          // Task fields
          contextId: messageId || "default-context",
          id: taskId,
          kind: "task",
          status: {
            state: "completed",
          },
          // Message fields (flattened at result level)
          messageId: responseMessageId,
          parts: [
            {
              kind: "text",
              text: replyText,
            },
          ],
          role: "agent",
        },
      });
    }

    // Handle standard REST format
    const { conversationId, userId, text, message } = req.body || {};

    // Support both 'text' and 'message' fields for compatibility
    const userText = text || message;

    if (!userText) {
      console.log("Missing text/message field in request");
      return res.status(400).json({
        error: "Missing text or message field",
        received: req.body,
      });
    }

    const cmd = new RecognizeTextCommand({
      botId: process.env.LEX_BOT_ID,
      botAliasId: process.env.LEX_BOT_ALIAS_ID,
      localeId: process.env.LEX_LOCALE_ID,
      sessionId: conversationId || userId || "default-session",
      text: userText,
    });

    const out = await lex.send(cmd);

    const lexMessages = (out.messages || [])
      .map((m) => m?.content)
      .filter(Boolean);

    const replyText = lexMessages.length ? lexMessages.join("\n") : "…";

    return res.json({
      conversationId: conversationId || null,
      messages: [{ role: "assistant", text: replyText }],
      raw: { sessionState: out.sessionState },
    });
  } catch (e) {
    console.error(e);
    return res
      .status(500)
      .json({ error: "A2A server error", details: String(e) });
  }
});

app.get("/health", (_, res) => res.send("ok"));

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`A2A server listening on ${port}`));
