.PHONY: deploy deploy-backend deploy-frontend release dev db seed api-test backup restore sandbox mirror-bases

# Production server: pay.tingtingsoft.vn — the ONLY deploy target (no staging).
PROD_SERVER := 139.59.121.152
SSH_PROD := ssh root@$(PROD_SERVER)
IMAGE_BACKEND ?= payroll-backend:prod
IMAGE_FRONTEND ?= payroll-frontend:prod
BUILDER ?= bb

# ─────────────────────────────────────────────────────────────────────────────
# GHCR base-image mirroring
#
# We vendor upstream base images into our own GHCR namespace so builds never
# depend on Docker Hub at build time (Docker Hub TLS-handshake timeouts are the
# #1 cause of deploy failures from Vietnam). `crane copy` is registry-to-
# registry — it does NOT route through the local Docker daemon, so it works
# even when `docker pull` from Docker Hub is failing locally. It preserves the
# exact upstream digest, so trust == Docker Official Image (no third-party
# mirror risk, appropriate for a money-moving system).
#
# After bumping a base image, re-run `make mirror-bases` and copy the printed
# digest into the matching FROM line in backend/Dockerfile or frontend/Dockerfile.
# ─────────────────────────────────────────────────────────────────────────────
GHCR_OWNER ?= 4rankng
BASE_IMAGES ?= node:22-alpine golang:1.27-alpine

# Mirror upstream Docker Hub base images into GHCR (registry-to-registry) and
# print the digest each image should be pinned to in the Dockerfiles.
mirror-bases:
	@command -v crane >/dev/null 2>&1 || { echo "❌ crane not installed. Run: brew install crane"; exit 1; }
	@for img in $(BASE_IMAGES); do \
		src="docker.io/library/$$img"; \
		dst="ghcr.io/$(GHCR_OWNER)/$$img"; \
		echo "🖼️  Mirroring $$src -> $$dst"; \
		crane copy "$$src" "$$dst" || { echo "❌ Failed to copy $$src"; exit 1; }; \
		echo "   pin digest: $$(crane digest $$dst)"; \
	done
	@echo "✅ Done. Pin the digests above into the Dockerfiles' FROM lines."

# ─────────────────────────────────────────────────────────────────────────────
# Production deploy
#
#   make deploy            build + ship BOTH services (backend first).
#   make deploy-backend    one service only — build from the working tree
#   make deploy-frontend   (linux/amd64), stream to the droplet as
#                          `docker save | zstd | ssh docker load` (the box has
#                          no GHCR creds), then `compose up -d --no-deps`:
#                          the container is recreated ONLY when its image or
#                          config actually changed. Backend waits for its
#                          Docker healthcheck, frontend for a loopback HTTP
#                          probe — no blind sleep.
#   make release           push the ghcr :latest release record. Deliberately
#                          NOT part of deploy: the registry push uploads the
#                          full image again and is bookkeeping, not shipping.
# ─────────────────────────────────────────────────────────────────────────────
deploy: deploy-backend deploy-frontend
	@echo "✅ Deployed $$(git rev-parse --short HEAD) to production — https://pay.tingtingsoft.vn"

deploy-backend:
	@$(MAKE) --no-print-directory -C backend image IMAGE=$(IMAGE_BACKEND)
	@echo "=== Shipping backend to $(PROD_SERVER) ==="
	docker save $(IMAGE_BACKEND) | zstd -3 -T0 | $(SSH_PROD) 'zstd -d | docker load'
	@echo "=== Recreating backend container ==="
	$(SSH_PROD) 'cd /opt/payroll && docker compose up -d --no-deps backend'
	@echo "=== Waiting for backend healthcheck ==="
	@$(SSH_PROD) 'i=0; while [ $$i -lt 30 ]; do s=$$(docker inspect -f "{{.State.Health.Status}}" payroll-backend 2>/dev/null); [ "$$s" = "healthy" ] && echo "✅ backend healthy" && exit 0; i=$$((i+1)); sleep 2; done; echo "❌ backend not healthy after 60s"; docker ps --format "{{.Names}} {{.Status}}" | grep payroll-backend; exit 1'

deploy-frontend:
	@$(MAKE) --no-print-directory -C frontend image IMAGE=$(IMAGE_FRONTEND)
	@echo "=== Shipping frontend to $(PROD_SERVER) ==="
	docker save $(IMAGE_FRONTEND) | zstd -3 -T0 | $(SSH_PROD) 'zstd -d | docker load'
	@echo "=== Recreating frontend container ==="
	$(SSH_PROD) 'cd /opt/payroll && docker compose up -d --no-deps frontend'
	@echo "=== Waiting for frontend to serve ==="
	@$(SSH_PROD) 'i=0; while [ $$i -lt 15 ]; do curl -sf -o /dev/null http://127.0.0.1:3000/ && echo "✅ frontend serving" && exit 0; i=$$((i+1)); sleep 2; done; echo "❌ frontend not serving after 30s"; exit 1'

release:
	@$(MAKE) --no-print-directory -C backend push
	@$(MAKE) --no-print-directory -C frontend push
	@echo "✅ ghcr release record updated"

# Start both frontend and backend dev servers
dev:
	@echo "🚀 Starting development environment..."
	$(MAKE) -C backend dev

db:
	$(MAKE) -C backend db

api-test:
	$(MAKE) -C backend api-test

# Seed local-dev login accounts: admin/quanly/ketoan/giamdoc/nhanvien,
# password Abc123 (PAYSUB D28). Dev only.
seed:
	$(MAKE) -C backend seed

# Start the local mock OnePay/9Pay sandbox (port 9001) for advance-payout testing
sandbox:
	$(MAKE) -C backend sandbox

# Backup production database to OneDrive
backup:
	$(MAKE) -C backend backup

# Load latest database backup from OneDrive
restore:
	$(MAKE) -C backend restore

# Open Adminer over an SSH tunnel -> http://localhost:18081 (no internet exposure).
# Starts the Adminer container on prod, forwards localhost:18081 -> prod loopback:8081, opens the page.
# Ctrl-C closes the tunnel. Safer than adminer-on: never opens UFW 8081 or the public /adminer path.
adminer:
	@echo "=== Opening Adminer over SSH tunnel ==="
	cd backend && make adminer
