# AgenticMarket Test MCP Server

This is an HTTP MCP (Model Context Protocol) server designed for testing. You can point your CLI, Claude Desktop, or VS Code / Cursor at this server to verify:

- Your proxy and routing are working correctly
- API key headers (like `x-api-key`) are forwarded properly
- Tools are discovered successfully by the MCP client
- The end-to-end flow of tool calling

## Publication

This server is prepared as a **Vercel Serverless Function**. Once deployed, the endpoint will be available at `/api/mcp`.

### Setup and Deployment

1. **Install Vercel CLI:**
   ```bash
   npm install -g vercel
   ```

2. **Run Locally for Testing:**
   ```bash
   npx vercel dev
   ```
   This will start the Vercel development server. Your MCP endpoint will be at `http://localhost:3000/api/mcp`.

3. **Deploy to Vercel:**
   ```bash
   npx vercel
   ```

### Using the MCP Server

Once running locally or deployed, configure your client to point to the server. For example, in a `.vscode/mcp.json` or equivalent setup file format:

```json
"agenticmarket-test": {
  "type": "http",
  "url": "http://localhost:3000/api/mcp"
}
```
*(Replace `http://localhost:3000` with your deployed Vercel URL when running in production).*

### Available Tools

- `ping` — Basic liveness check returning uptime.
- `hello` — Welcome message for testing basic string passing.
- `echo` — Echoes back any message you send.
- `inspect_request` — Shows the HTTP headers and `x-api-key` received by the server to help debug proxy/auth headers.
- `marketplace_status` — Fake marketplace information for UI testing.
- `math` — Basic arithmetic (add, subtract, multiply) for testing parameter inputs.
- `timestamp` — Current server time.
- `uuid` — Generates a random UUID.

### Authentication

You can optionally enforce authentication by setting the `REQUIRE_API_KEY` environment variable on Vercel. When set, clients must pass this exact value in the `x-api-key` header, or they will receive an unauthorized error.
