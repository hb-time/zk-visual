.PHONY: install dev-server dev-web build run test fmt clippy check docker

install:
	npm install

dev-server:
	cargo run -p zk-server

dev-web:
	npm run dev:web

build:
	npm run build:web
	cargo build --workspace --release

run:
	npm run build:web
	cargo run -p zk-server --release

test:
	cargo test --workspace

fmt:
	cargo fmt --all

clippy:
	cargo clippy --workspace --all-targets -- -D warnings

check:
	cargo fmt --all -- --check
	cargo clippy --workspace --all-targets -- -D warnings
	cargo test --workspace
	npm run typecheck:web
	npm run build:web

docker:
	docker build -t zk-visual:latest .
