# Tripora

Tripora preserves the original React homepage, destination experiences and Goa video. The application adds account management, a MongoDB destination catalog, AI trip planning, a travel assistant, and a sandbox booking workflow for flights, trains, buses and hotels.

## Run with Docker Compose

1. Install Docker with Compose and start the Docker engine.
2. Copy the root `.env.example` to `.env` if that file does not exist. Generate two different random secrets for `JWT_SECRET` and `AI_INTERNAL_KEY`. One way to generate each secret is `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`.
3. Set the credentials for any optional integrations you want to exercise.
4. Run `docker compose up --build` from this directory and open [Tripora locally](http://localhost:5173).

The Compose MongoDB has a private network and a persistent local volume. Compose publishes the web server only on the local machine. Gateway and LLM services receive requests only when their integration is used.

## Run each service locally

Use Node 24, Python 3.14, and a running MongoDB database. Use separate terminals in the indicated directories. Copy each example only when its corresponding environment file is missing.

| Directory | Setup and run |
| --- | --- |
| `server` | Set `MONGO_URI`, `JWT_SECRET` and optional integrations in `.env`. Run `npm ci` then `npm start`. |
| `ai-service` | Copy `.env.example` to `.env` and configure the model and shared key. Run `python -m venv .venv`, then `.venv\Scripts\python.exe -m pip install -r requirements.txt` and `.venv\Scripts\python.exe -m uvicorn app.main:app --env-file .env`. On Linux/macOS use `.venv/bin/python`. |
| `client` | Run `npm ci` then `npm run dev`. The API defaults to port 5000. Set `VITE_API_URL` in `.env` to override it. |

Register normally before assigning an administrator. From `server`, run `node grantAdmin.js your-admin@example.com` with the intended database configured. In Compose use `docker compose exec api node grantAdmin.js your-admin@example.com`. Roles are read from the database on every protected request.

## Configuration

| Variable | Scope | Purpose |
| --- | --- | --- |
| `PORT` | API | Express listening port, default 5000. |
| `MONGO_URI` | API | MongoDB connection string for local MongoDB or Atlas. |
| `JWT_SECRET` | API | Server-only signing key for sessions and short-lived offer quotes. |
| `CLIENT_ORIGIN` | API | Exact browser origin used for development CORS and password reset links. |
| `AI_URL` | API | FastAPI origin. Default in the local example is port 8000. |
| `AI_INTERNAL_KEY` | API and AI | Shared secret for private FastAPI requests. |
| `TRIPORA_API_URL` | AI | Express API base used by public read-only MCP tools, including the `/api` path. |
| `OPENAI_API_KEY`, `LLM_MODEL` | AI | API key and model supporting structured outputs and tool calling. A supported OpenAI-compatible endpoint can be configured through `OPENAI_BASE_URL`. |
| `EMBEDDING_MODEL` | AI | Optional OpenAI-compatible embedding model for hybrid catalog retrieval. MongoDB text search still runs when this is unset. |
| `LANGSMITH_TRACING`, `LANGSMITH_API_KEY`, `LANGSMITH_PROJECT` | AI | Optional tracing. Enable only in an environment permitted to send travel prompts and tool results to LangSmith. |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | API | Sandbox key pair. The ID must start with `rzp_test_`. Enable automatic capture in the test account. |
| `RESEND_API_KEY`, `RESET_FROM` | API | Optional Resend API key and verified sender for password-reset email. |
| `VITE_API_URL` | Client | Public API base URL. The Compose build uses same-origin `/api`. |

The supplied server example originally contained credential-like values. The current example carries placeholders. Rotate any real Atlas credentials or JWT secrets that match the old distribution before using it with a shared environment.

## Try the workflows

- Open **Destinations** for the original travel experiences and searchable MongoDB guide. Sign in to save favourites.
- Open **Trip Planner**, confirm the preferences, then generate and save an AI itinerary. Regenerate one day or use a natural-language revision from the itinerary's assistant link.
- Open **Travel tools → Search travel**. Choose a category, supply dates and select a demo offer. Enter traveller names, confirm the booking and explicitly start Razorpay test checkout.
- **My trips** lists bookings, refundable states, saved itineraries and favourites. After a captured test payment it can download a text demo confirmation. Use **Check gateway status** if Checkout closes before the callback finishes.
- **Administration** lists database users and bookings, groups booking counts by category and state, reports confirmed test amounts and edits destination content.

Every inventory offer is from the sandbox adapter. A test payment and its confirmation represent a simulated reservation. Live inventory, fulfilment, cancellation rules and provider approval require an authorized adapter for each transport or hotel provider.

## Verification

```powershell
npm ci --prefix client
npm ci --prefix server
npm test --prefix server
npm run lint --prefix client
npm run build --prefix client
```

Set `TRIPORA_TEST_MONGOD` to the executable path of a local `mongod` before running the server suite to include the database integration test. It starts an isolated temporary database and uses controlled Razorpay API responses for verification and refunds.

From `client`, run `npx playwright install chromium` once and `npm test`. You can set `PLAYWRIGHT_CHROMIUM_PATH` to a compatible browser executable instead. From `ai-service`, run `.venv\Scripts\python.exe -m pytest` or `.venv/bin/python -m pytest`. Python tests start a real MCP stdio child process and use deterministic model doubles. For optional context-recall scoring, install `requirements-evaluation.txt` in the AI virtual environment, export `LLM_MODEL` and `OPENAI_API_KEY`, and run `python -m app.evaluate_retrieval tests/retrieval_examples.jsonl` from `ai-service`. The examples are curated fixtures. Replace their retrieved context with captured results when evaluating a deployed configuration.

Run `docker compose config --quiet` after configuring the Compose environment. Running the complete stack in containers additionally requires an active Docker engine.

## Architecture and deployment

[Audit and phase plan](docs/implementation.md) · [API and deployment notes](docs/architecture.md)
