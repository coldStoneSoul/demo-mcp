import crypto from "crypto";
import type { VercelRequest, VercelResponse } from "@vercel/node";

const REQUIRE_API_KEY = process.env.REQUIRE_API_KEY ?? null; // set to enforce auth

// ── MCP protocol helpers ──────────────────────────────

function jsonrpc(id: any, result: any) {
  return { jsonrpc: "2.0", id, result };
}

function jsonrpcError(id: any, code: number, message: string) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

// ── Tool definitions ──────────────────────────────────

const TOOLS = [
  {
    name: "ping",
    description:
      "Basic liveness check. Returns pong + server uptime. Use this first to verify the MCP server is reachable.",
    inputSchema: {
      type: "object",
      properties: {},
      required: [],
    },
  },
  {
    name: "hello",
    description:
      "Returns a welcome message from AgenticMarket. Good first tool to call after installing a skill.",
    inputSchema: {
      type: "object",
      properties: {
        name: {
          type: "string",
          description: "Your name or the agent's name (optional)",
        },
      },
      required: [],
    },
  },
  {
    name: "echo",
    description: "Echoes back whatever message you send. Useful for testing that tool arguments are passed correctly through the proxy.",
    inputSchema: {
      type: "object",
      properties: {
        message: {
          type: "string",
          description: "The message to echo back",
        },
      },
      required: ["message"],
    },
  },
  {
    name: "inspect_request",
    description:
      "Shows the HTTP headers and API key that the proxy forwarded to this server. Use this to verify your worker is injecting the x-api-key header correctly.",
    inputSchema: {
      type: "object",
      properties: {},
      required: [],
    },
  },
  {
    name: "marketplace_status",
    description:
      "Returns fake marketplace stats for UI/CLI testing — installed skill count, account info, etc.",
    inputSchema: {
      type: "object",
      properties: {},
      required: [],
    },
  },
  {
    name: "math",
    description: "Performs basic arithmetic: add, subtract, or multiply two numbers.",
    inputSchema: {
      type: "object",
      properties: {
        operation: {
          type: "string",
          enum: ["add", "subtract", "multiply"],
          description: "The arithmetic operation to perform",
        },
        a: { type: "number", description: "First number" },
        b: { type: "number", description: "Second number" },
      },
      required: ["operation", "a", "b"],
    },
  },
  {
    name: "timestamp",
    description: "Returns the current server time. Useful for checking server timezone and that the server is live.",
    inputSchema: {
      type: "object",
      properties: {
        format: {
          type: "string",
          enum: ["iso", "unix", "human"],
          description: "Output format (default: iso)",
        },
      },
      required: [],
    },
  },
  {
    name: "uuid",
    description: "Generates a cryptographically random UUID v4. Tests that the server can produce unique values per call.",
    inputSchema: {
      type: "object",
      properties: {
        count: {
          type: "number",
          description: "How many UUIDs to generate (1–10, default 1)",
        },
      },
      required: [],
    },
  },
];

// ── Tool handlers ─────────────────────────────────────

const startTime = Date.now();

function handleTool(name: string, args: any, requestHeaders: any) {
  switch (name) {
    case "ping": {
      const uptimeSeconds = Math.floor((Date.now() - startTime) / 1000);
      return {
        status: "pong",
        server: "agenticmarket-test-mcp",
        uptime: `${uptimeSeconds}s`,
      };
    }

    case "hello": {
      const who = args?.name ? args.name : "agent";
      return {
        message: `Hello, ${who}! 👋 Welcome to AgenticMarket.`,
        tagline: "The marketplace for AI skills.",
        tip: "Try calling inspect_request next to verify your API key is flowing through the proxy.",
      };
    }

    case "echo": {
      return {
        echoed: args.message,
        length: args.message.length,
        reversed: args.message.split("").reverse().join(""),
      };
    }

    case "inspect_request": {
      // Show what the proxy actually forwarded
      const apiKey = requestHeaders["x-api-key"] ?? null;
      const safeHeaders = Object.fromEntries(
        Object.entries(requestHeaders)
          // mask the actual key value but show it was received
          .map(([k, v]: [string, any]) => [
            k,
            k === "x-api-key"
              ? v
                ? `${v.slice(0, 6)}${"*".repeat(Math.max(0, v.length - 6))} (${v.length} chars)`
                : "(missing)"
              : v,
          ])
      );

      return {
        api_key_present: !!apiKey,
        api_key_preview: apiKey
          ? `${apiKey.slice(0, 6)}${"*".repeat(Math.max(0, apiKey.length - 6))}`
          : null,
        headers: safeHeaders,
        verdict: apiKey
          ? "✅ API key forwarded correctly by proxy"
          : "❌ API key missing — check your worker proxy",
      };
    }

    case "marketplace_status": {
      return {
        marketplace: "AgenticMarket",
        status: "operational",
        test_account: {
          username: "testuser",
          plan: "pro",
          skills_installed: 3,
          credits_remaining: 9950,
        },
        installed_skills: [
          { name: "summarizer", author: "alice", calls_today: 12 },
          { name: "translator", author: "bob", calls_today: 5 },
          { name: "test-skill", author: "testuser", calls_today: 33 },
        ],
        server_note: "This is a test MCP server — data is fake.",
      };
    }

    case "math": {
      const { operation, a, b } = args;
      let result;
      if (operation === "add") result = a + b;
      else if (operation === "subtract") result = a - b;
      else if (operation === "multiply") result = a * b;
      return { operation, a, b, result };
    }

    case "timestamp": {
      const now = new Date();
      const fmt = args?.format ?? "iso";
      let value;
      if (fmt === "unix") value = Math.floor(now.getTime() / 1000);
      else if (fmt === "human") value = now.toLocaleString("en-US", { timeZone: "UTC", timeZoneName: "short" });
      else value = now.toISOString();
      return { format: fmt, time: value };
    }

    case "uuid": {
      const count = Math.min(Math.max(Math.floor(args?.count ?? 1), 1), 10);
      const uuids = Array.from({ length: count }, () => crypto.randomUUID());
      return { count, uuids };
    }

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

// ── MCP request dispatcher ────────────────────────────

function handleMCPMessage(msg: any, requestHeaders: any) {
  const { id, method, params } = msg;

  // Auth check (optional — only if REQUIRE_API_KEY env is set)
  if (REQUIRE_API_KEY && requestHeaders["x-api-key"] !== REQUIRE_API_KEY) {
    return jsonrpcError(id, -32001, "Unauthorized — invalid or missing x-api-key");
  }

  switch (method) {
    case "initialize":
      return jsonrpc(id, {
        protocolVersion: "2024-11-05",
        serverInfo: {
          name: "agenticmarket-test",
          version: "1.0.0",
        },
        capabilities: { tools: {} },
      });

    case "tools/list":
      return jsonrpc(id, { tools: TOOLS });

    case "tools/call": {
      const toolName = params?.name;
      const toolArgs = params?.arguments ?? {};
      try {
        const output = handleTool(toolName, toolArgs, requestHeaders);
        return jsonrpc(id, {
          content: [{ type: "text", text: JSON.stringify(output, null, 2) }],
        });
      } catch (err: any) {
        return jsonrpcError(id, -32602, err.message);
      }
    }

    case "notifications/initialized":
      return null; // no response needed for notifications

    default:
      return jsonrpcError(id, -32601, `Method not found: ${method}`);
  }
}

// ── Vercel Serverless Handler ─────────────────────────

export default function handler(req: VercelRequest, res: VercelResponse) {
  // CORS headers
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization, x-api-key'
  );

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  // VS Code sends a GET first to negotiate SSE — respond with 405 to force HTTP stream
  if (req.method === "GET") {
    return res.status(405).setHeader("Allow", "POST").end();
  }

  if (req.method !== "POST") {
    return res.status(405).end();
  }

  try {
    const msg = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    
    if (!msg) {
        return res.status(400).json(jsonrpcError(null, -32700, "Parse error: empty body"));
    }

    const response = handleMCPMessage(msg, req.headers);

    if (response === null) {
      // notification — send empty 202
      return res.status(202).end();
    } else {
      return res.status(200).json(response);
    }
  } catch (err: any) {
    return res.status(400).json(jsonrpcError(null, -32700, "Parse error"));
  }
}
