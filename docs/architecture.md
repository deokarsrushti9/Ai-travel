# Architecture and API

Vite serves the React client. Express owns authorization, MongoDB reads and writes, inventory quote signing and gateway calls. FastAPI receives a private shared-key request from Express and hosts LangGraph. The Python MCP server is a separate child started over stdio by the MCP client. The child receives the public Express base URL. It can search catalog content and demo inventory, check Open-Meteo weather, calculate estimates, and report the status of a booking explicitly shared by its owner. Express resolves the booking and passes only the reference and current status to the isolated child process. The child receives no MongoDB, LLM or gateway credentials.

LangGraph classifies the request, restricts tool bindings to the selected capability, then follows a bounded tool/answer loop. Booking intent provides checkout guidance. Payment and booking writes are exclusively in authenticated Express endpoints with explicit confirmations. Graph checkpoints live for the duration of a turn. MongoDB persists a bounded conversation history across turns and service restarts. Express resolves the owner of each conversation and itinerary before passing any context to Python. AI prompts and output should be handled as generated content. Logs record intent, latency, error classes and token usage available from the final assistant graph.

Itinerary generation retrieves catalog context over MCP. An optional embedding model enables reciprocal-rank fusion of MongoDB text matches and an in-memory Qdrant index over up to 60 catalog records. The index rebuilds when those records change. RAGAS context recall can be run against curated JSONL references.

## Endpoint groups

| Prefix | Access and operations |
| --- | --- |
| `/api/auth` | `POST /register`, `/login`, `/forgot-password`, `/reset-password`. Bearer auth for `GET/PATCH /me` and `POST /logout`. Logout revokes all active tokens for the account. |
| `/api/travel` | Public destination list/detail and `POST /search/:category`. Owner-scoped favourites, trips, bookings, and confirmed demo confirmation downloads. |
| `/api/ai` | Bearer auth and owner-scoped `POST /plan`, `GET /trips/:id`, `POST /trips/:id/regenerate`, `POST /trips/:id/revise`, `GET /conversations`, `POST /chat`. |
| `/api/payments/:reference` | Owner-scoped `POST /order`, `/verify`, `/reconcile`, `/cancel`. Gateway-reported capture, currency, order and amount must match before confirmation. |
| `/api/admin` | Database-validated admin role for `GET /overview`, `/users`, `/bookings`, and `PUT /destinations/:slug`. |

## Lifecycle and failure recovery

Offer quotes expire after 15 minutes. Booking creation uses a user-scoped request ID and derives the price from the signed quote. An atomic checkout lock prevents concurrent order creation. Order creation recovery looks for the existing booking receipt before issuing a new order. Verification uses the stored order ID to check the Checkout signature and the payment entity from Razorpay. Reconciliation can recover a captured test payment when its browser callback was interrupted. Failed test attempts leave the order available for retry. Unpaid bookings can be closed before checkout starts. Cancelling a confirmed future booking transitions to refund pending until the gateway reports the refund processed.

MongoDB stores itinerary data within the saved trip, payments and category-specific provider offer snapshots within bookings, and bounded messages within conversations.

## AWS deployment notes

Build client, API and AI images with their Dockerfiles. For a managed deployment, publish images to ECR and run the API and AI on ECS/Fargate with private networking and service discovery. The provided Nginx web image expects the API hostname `api`. Preserve that DNS name or template its upstream for the deployment. Terminate HTTPS on an Application Load Balancer. Configure the API to use MongoDB Atlas over a restricted network path. Provide runtime credentials through task secrets, set the public HTTPS origin, and keep the AI service reachable only by the API. Keep the test checkout configuration in sandbox deployments.

Before a public deployment, use a distributed rate limiter at the edge, durable external monitoring and backup/restore procedures. The built-in rate limiter is process-local and uses the direct client address. Keep telemetry opt-in for private user content. Live booking requires independently authorized providers, order reconciliation and production payment approval.
