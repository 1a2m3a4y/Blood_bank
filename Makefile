.PHONY: up down logs build test seed migrate ps clean

up:
	docker compose up --build -d

down:
	docker compose down

logs:
	docker compose logs -f

build:
	docker compose build

ps:
	docker compose ps

seed:
	node scripts/seed.js

test:
	npm test

clean:
	docker compose down -v
