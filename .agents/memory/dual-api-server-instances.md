---
name: Dual api-server instances (two ports, same DB)
description: Why two api-server processes run at once, how they diverge, and which one the preview actually uses.
---

# Two api-server instances run simultaneously

This project starts the api-server **twice**:
- The legacy umbrella workflow **`Start application`** runs `PORT=5000 api-server & PORT=5173 ffpma`.
- The per-artifact workflow **`artifacts/api-server: API Server`** runs the same server on its own assigned port (observed as **8080**).

Both connect to the **same Postgres** and both run the full startup seed path on boot.

**Why this bites you:** restarting one workflow does NOT restart the other. After editing server code and restarting only one, the other port keeps serving **stale code** — e.g. new routes return 404 and `drizzle select()` omits a newly-added column (so a new field reads as `null`) on the stale instance, while the freshly-restarted instance is correct. This looks like a caching or DB bug but is really two code versions live at once.

**How to apply:**
- The preview proxy routes the ffpma artifact (`/`) → the **api-server artifact** workflow (port 8080), so that is the instance the user actually sees. Verify there.
- After any api-server change, restart **both** `artifacts/api-server: API Server` and `Start application` to avoid a stale instance serving old behavior on port 5000.
- When curl results disagree between ports 5000 and 8080, suspect the stale-instance split before suspecting cache/DB.
