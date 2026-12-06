# Load environment variables from .env file (optional — local dev only;
# push/deploy must run without it: GHCR_OWNER has a ?= fallback and the GHCR
# token is resolved at runtime via ../scripts/ghcr-token.sh).
# Export ONLY real KEY=value assignments — the naive `sed 's/=.*//'` form also
# turned comment text (e.g. "# GHCR_TOKEN is a secret...") into empty exported
# variable names, clobbering GHCR_TOKEN's ?= fallback below.
-include .env
export $(shell test -f .env && grep -E '^[A-Za-z_][A-Za-z0-9_]*=' .env | sed 's/=.*//' || true)

# Variables
GHCR_OWNER ?= 4rankng
IMAGE_NAME = payroll-frontend
TAG ?= latest
FULL_IMAGE_NAME = ghcr.io/$(GHCR_OWNER)/$(IMAGE_NAME):$(TAG)
# Production droplet: pay.tingtingsoft.vn — the only deploy target.
PROD_SERVER ?= 139.59.121.152

# GHCR auth token is resolved inside the push recipe at runtime via
# ../scripts/ghcr-token.sh (env GHCR_TOKEN → Docker keychain → legacy ~/.zshrc).
# It is deliberately NOT a make variable: a $(shell) failure would silently
# expand to an empty token and surface as a cryptic "denied: denied" at login,
# and make -n would print the expanded token.
# NOTE for future editors: ../scripts resolves from frontend/ (and backend/) to
# the repo-root scripts dir; this only holds while these Makefiles sit one
# level below the repo root.

# Buildx builder (shared with backend) — persistent docker-container builder.
# Layer cache lives in the builder's own volume and survives across builds;
# the expensive steps (pnpm install, Vite caches) are covered by RUN
# --mount=type=cache mounts, which persist in that same volume. There is no
# --cache-to/--cache-from on purpose: a local mode=max export re-packs every
# intermediate layer through Docker Desktop's VM→host share (~20 min per
# deploy, 5.5GB on disk) and only benefits ephemeral CI builders — CI was
# removed in 85cec106. If `bb` is ever recreated, expect one cold rebuild.
BUILDER ?= bb

.PHONY: push
push:
	@docker buildx inspect $(BUILDER) >/dev/null 2>&1 || docker buildx create --name $(BUILDER) --driver docker-container --use
	@docker buildx use $(BUILDER)
	@docker buildx inspect --bootstrap >/dev/null
	@GHCR_TOKEN=$$(../scripts/ghcr-token.sh payroll-frontend) || { \
		echo "❌ GHCR token resolution failed — see message above."; exit 1; }; \
	echo "Logging in to GHCR as $(GHCR_OWNER)"; \
	printf '%s\n' "$$GHCR_TOKEN" | docker login ghcr.io --username $(GHCR_OWNER) --password-stdin
	@echo "Building & pushing amd64 image with production environment variables: $(FULL_IMAGE_NAME)"
	docker buildx build \
		--platform linux/amd64 \
		--build-arg VITE_API_BASE_URL= \
		--build-arg VITE_API_VERSION=/api/v1 \
		--build-arg VITE_API_TIMEOUT=30000 \
		--tag $(FULL_IMAGE_NAME) \
		--push \
		.
	@echo "Successfully pushed $(FULL_IMAGE_NAME)"

# Build the amd64 production image locally and load it into the daemon for
# the root Makefile's deploy targets to ship. IMAGE overrides the tag.
IMAGE ?= payroll-frontend:prod
.PHONY: image
image:
	docker buildx inspect $(BUILDER) >/dev/null 2>&1 || docker buildx create --name $(BUILDER) --driver docker-container
	docker buildx use $(BUILDER)
	docker buildx build \
		--platform linux/amd64 \
		--build-arg VITE_API_BASE_URL=https://pay.tingtingsoft.vn \
		--build-arg VITE_API_VERSION=/api/v1 \
		--build-arg VITE_API_TIMEOUT=30000 \
		--tag $(IMAGE) \
		--load \
		.

# Deploy the frontend service on the production droplet (root Makefile owns
# the transfer + recreate + health-wait flow).
deploy:
	@$(MAKE) --no-print-directory -C .. deploy-frontend

# Run unit tests
.PHONY: test
test:
	@echo "Running unit tests..."
	yarn test

# Run unit tests once (CI mode)
.PHONY: test-ci
test-ci:
	@echo "Running unit tests in CI mode..."
	yarn test:run

# Run unit tests with UI
.PHONY: test-ui
test-ui:
	@echo "Running unit tests with UI..."
	yarn test:ui








