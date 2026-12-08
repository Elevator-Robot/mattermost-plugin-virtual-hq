.PHONY: setup test security dist
setup:
	npm ci
	go mod download
test:
	go test -race ./server/... ./internal/...
	go vet ./server/... ./internal/...
	python3 -m unittest discover -s tests -p '*_test.py'
	npm test
security:
	npm audit --audit-level=low
	go run golang.org/x/vuln/cmd/govulncheck@v1.10.0 ./server/... ./internal/...
dist:
	npm run assets
	npm run build
	npm run package
