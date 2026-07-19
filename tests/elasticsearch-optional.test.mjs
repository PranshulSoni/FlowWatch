import assert from "node:assert/strict"
import { resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { test } from "node:test"

const repoRoot = resolve(fileURLToPath(new URL("..", import.meta.url)))
const distValidationConfigPath = resolve(repoRoot, "packages/flowwatch/dist/runtime/config/validationConfig.js")
const distNormalizeConfigPath = resolve(repoRoot, "packages/flowwatch/dist/runtime/config/normalizeConfig.js")
const distHealthServicePath = resolve(repoRoot, "packages/flowwatch/dist/runtime/health/healthService.js")
const distHealthCheckPath = resolve(repoRoot, "packages/flowwatch/dist/runtime/healthCheck.js")
const distErrorEnginePath = resolve(repoRoot, "packages/flowwatch/dist/engine/errors/errorEngine.js")
const distTraceEnginePath = resolve(repoRoot, "packages/flowwatch/dist/engine/trace/traceEngine.js")

function importFresh(filePath) {
    const url = pathToFileURL(filePath)
    url.search = Date.now().toString()
    return import(url.href)
}

test("Config Validation - allows omitting elasticsearch", async () => {
    const { validateConfig } = await importFresh(distValidationConfigPath)
    const config = {
        db: {},
        redis: { url: "redis://localhost" }
    }
    const validated = validateConfig(config)
    assert.ok(validated)
    assert.equal(validated.elasticsearch, undefined)
})

test("Config Normalization - normalizes omitted elasticsearch as undefined", async () => {
    const { normalizeConfig } = await importFresh(distNormalizeConfigPath)
    const config = {
        db: {},
        redis: { url: "redis://localhost" }
    }
    const normalized = await normalizeConfig(config)
    assert.ok(normalized)
    assert.equal(normalized.elasticsearch, undefined)
})

test("Health Service - checkElasticsearchHealth returns disabled status for null client", async () => {
    const { checkElasticsearchHealth } = await importFresh(distHealthServicePath)
    const result = await checkElasticsearchHealth(null)
    assert.deepEqual(result, { status: "disabled", latencyMs: 0 })
})

test("Health Check Endpoint - pingElasticsearch returns disabled status for null client", async () => {
    const { createHealthRouter } = await importFresh(distHealthCheckPath)
    
    // Mock Postgres Pool and Redis client
    const mockPool = {
        query: async () => ({ rows: [] })
    }
    const mockRedis = {
        ping: async () => "PONG"
    }
    
    const router = createHealthRouter(mockPool, mockRedis, null)
    assert.ok(router)
    
    let responseData = null
    let responseStatus = null
    const mockRes = {
        status(code) {
            responseStatus = code
            return this
        },
        json(data) {
            responseData = data
            return this
        }
    }
    
    const getHandler = router.stack.find(layer => layer.route && layer.route.path === "/" && layer.route.methods.get)?.route.stack[0].handle
    assert.ok(getHandler)
    
    await getHandler({}, mockRes, () => {})
    assert.equal(responseStatus, 200)
    assert.ok(responseData)
    assert.equal(responseData.status, "ok")
    assert.deepEqual(responseData.checks.elasticsearch, { status: "disabled", latencyMs: 0 })
})

test("Error Engine - captureError executes without throwing when elasticsearchClient is null", async () => {
    const { captureError } = await importFresh(distErrorEnginePath)
    
    let queryCalled = false
    const mockPool = {
        query: async (sql, params) => {
            queryCalled = true
            return {
                rows: [{
                    id: "err-1",
                    trace_id: "trace-1",
                    span_id: "span-1",
                    source: "http",
                    category: "server",
                    level: "error",
                    message: "Test error",
                    stack: "",
                    name: "Error",
                    status_code: 500,
                    fingerprint: "fp-1",
                    metadata: null,
                    occurred_at: new Date(),
                    created_at: new Date()
                }]
            }
        }
    }
    
    const engineOptions = {
        pool: mockPool,
        elasticsearchClient: null
    }
    
    const storedError = await captureError(engineOptions, new Error("Test error"), {
        source: "http",
        statusCode: 500
    })
    
    assert.ok(storedError)
    assert.equal(queryCalled, true)
    assert.equal(storedError.id, "err-1")
})

test("Trace Engine - endSpan executes without throwing when elasticsearchClient is null", async () => {
    const { endSpan } = await importFresh(distTraceEnginePath)
    
    let queryCalled = false
    const mockPool = {
        query: async (sql, params) => {
            queryCalled = true
            return {
                rows: [{
                    id: "span-1",
                    trace_id: "trace-1",
                    parent_span_id: null,
                    name: "test-span",
                    type: "http",
                    status: "ok",
                    duration_ms: 10,
                    metadata: null,
                    started_at: new Date(),
                    ended_at: new Date(),
                    created_at: new Date()
                }]
            }
        }
    }
    
    const span = {
        id: "span-1",
        startedAt: Date.now() - 10
    }
    
    await assert.doesNotReject(async () => {
        await endSpan(mockPool, null, span, "ok")
    })
    assert.equal(queryCalled, true)
})
