import assert from "node:assert/strict"
import { createServer } from "node:http"
import { resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import express from "express"
import { test } from "node:test"

const repoRoot = resolve(fileURLToPath(new URL("..", import.meta.url)))
const routerPath = resolve(repoRoot, "packages/flowwatch/dist/dashboard/routes/router.js")

function importFresh(filePath) {
    const url = pathToFileURL(filePath)
    url.search = `dashboard-contract-${Date.now()}`
    return import(url.href)
}

const now = new Date("2026-08-20T00:00:00.000Z")
const earlier = new Date("2026-08-19T23:59:55.000Z")

const workflow = {
    id: "00000000-0000-0000-0000-000000000001",
    name: "checkout",
    version: 1,
    created_at: earlier,
    updated_at: now,
}

const definitionSteps = [
    { id: "step-definition-1", workflow_id: workflow.id, step_index: 0, name: "reserve-stock", max_retries: 1 },
    { id: "step-definition-2", workflow_id: workflow.id, step_index: 1, name: "charge-card", max_retries: 2 },
]

const execution = {
    id: "00000000-0000-0000-0000-000000000002",
    workflow_id: workflow.id,
    workflow_name: workflow.name,
    workflow_version: 1,
    status: "failed",
    input: { orderId: "order-1" },
    output: null,
    error: { name: "CardError", message: "Card declined" },
    created_at: earlier,
    started_at: earlier,
    completed_at: null,
    failed_at: now,
}

const executionSteps = [
    {
        id: "step-execution-1",
        execution_id: execution.id,
        workflow_step_id: definitionSteps[0].id,
        step_index: 0,
        step_name: "reserve-stock",
        status: "completed",
        input: null,
        output: { reserved: true },
        error: null,
        attempt_count: 1,
        max_retries: 1,
        created_at: earlier,
        started_at: earlier,
        completed_at: new Date("2026-08-19T23:59:56.000Z"),
        failed_at: null,
        next_retry_at: null,
    },
    {
        id: "step-execution-2",
        execution_id: execution.id,
        workflow_step_id: definitionSteps[1].id,
        step_index: 1,
        step_name: "charge-card",
        status: "failed",
        input: null,
        output: null,
        error: { name: "CardError", message: "Card declined" },
        attempt_count: 3,
        max_retries: 2,
        created_at: earlier,
        started_at: new Date("2026-08-19T23:59:56.000Z"),
        completed_at: null,
        failed_at: now,
        next_retry_at: null,
    },
]

const flag = {
    id: "00000000-0000-0000-0000-000000000003",
    key: "checkout-v2",
    description: "New checkout flow",
    enabled: true,
    rollout_percentage: 50,
    rule_count: 1,
    created_at: earlier,
    updated_at: now,
}

const trace = {
    id: "00000000-0000-0000-0000-000000000004",
    method: "POST",
    path: "/checkout",
    status_code: 500,
    duration_ms: 125,
    user_id: "user-1",
    ip: "127.0.0.1",
    user_agent: "test",
    metadata: {},
    started_at: earlier,
    ended_at: now,
    created_at: earlier,
}

const span = {
    id: "00000000-0000-0000-0000-000000000005",
    trace_id: trace.id,
    parent_span_id: null,
    name: "charge-card",
    type: "external_api",
    status: "error",
    duration_ms: 100,
    metadata: {},
    started_at: earlier,
    ended_at: now,
    created_at: earlier,
}

const error = {
    id: "00000000-0000-0000-0000-000000000006",
    trace_id: trace.id,
    span_id: span.id,
    source: "workflow",
    category: "dependency",
    level: "error",
    message: "Card declined",
    stack: "CardError: Card declined",
    name: "CardError",
    status_code: 502,
    fingerprint: "card-error",
    metadata: {},
    occurred_at: now,
    created_at: now,
}

class MockPool {
    async query(sql, params = []) {
        if (sql.includes("SELECT 1")) return { rows: [{ result: 1 }] }
        if (sql.includes("COUNT(*)::int AS count FROM flowwatch_feature_flags")) return { rows: [{ count: 1 }] }
        if (sql.includes("FROM flowwatch_feature_flags flags")) return { rows: [flag] }
        if (sql.includes("COUNT(*)::int AS count FROM flowwatch_workflows")) return { rows: [{ count: 1 }] }
        if (sql.includes("FROM flowwatch_workflows") && sql.includes("WHERE name = $1")) return { rows: [workflow] }
        if (sql.includes("FROM flowwatch_workflows")) return { rows: [workflow] }
        if (sql.includes("COUNT(*)::int AS count FROM flowwatch_workflow_executions")) return { rows: [{ count: 1 }] }
        if (sql.includes("FROM flowwatch_workflow_executions WHERE id = $1")) return { rows: [execution] }
        if (sql.includes("FROM flowwatch_workflow_executions") && sql.includes("WHERE workflow_name = $1")) return { rows: [execution] }
        if (sql.includes("FROM flowwatch_workflow_executions")) return { rows: [execution] }
        if (sql.includes("FROM flowwatch_workflow_step_executions") && sql.includes("WHERE execution_id = ANY")) return { rows: executionSteps }
        if (sql.includes("FROM flowwatch_workflow_step_executions") && sql.includes("WHERE execution_id = $1")) return { rows: executionSteps }
        if (sql.includes("FROM flowwatch_workflow_steps")) return { rows: definitionSteps }
        if (sql.includes("COUNT(*)::int AS count FROM flowwatch_request_traces")) return { rows: [{ count: 1 }] }
        if (sql.includes("FROM flowwatch_request_traces") && sql.includes("WHERE id = $1")) return { rows: [trace] }
        if (sql.includes("FROM flowwatch_request_traces")) return { rows: [trace] }
        if (sql.includes("FROM flowwatch_trace_spans")) return { rows: [span] }
        if (sql.includes("COUNT(*)::int AS count FROM flowwatch_errors")) return { rows: [{ count: 1 }] }
        if (sql.includes("FROM flowwatch_errors") && sql.includes("WHERE trace_id = $1")) return { rows: [error] }
        if (sql.includes("FROM flowwatch_errors") && sql.includes("WHERE id = $1")) return { rows: [error] }
        if (sql.includes("FROM flowwatch_errors")) return { rows: [error] }
        return { rows: [] }
    }
}

function makeConfig() {
    return {
        runtime: { serviceName: "checkout-api", environment: "test" },
        dashboard: { path: "/ops", enabled: true, token: undefined, auth: undefined },
        worker: { enabled: true, workflowConcurrency: 1 },
        migrations: { autoRun: false },
    }
}

async function withDashboard(callback) {
    const { createDashboardRouter } = await importFresh(routerPath)
    const app = express()
    const logStore = {
        async query() {
            return [{ level: "info", message: "checkout started", metadata: { orderId: "order-1" }, logged_at: now }]
        },
    }
    const metrics = {
        async snapshot() {
            return "# HELP http_requests_total Total number of HTTP requests\nhttp_requests_total{method=\"GET\",route=\"/ops\",status_code=\"200\"} 3\n"
        },
    }
    app.use("/ops", createDashboardRouter({
        config: makeConfig(),
        postgresPool: new MockPool(),
        redisClient: { async ping() { return "PONG" } },
        elasticsearchClient: null,
        logStore,
        metrics,
    }))

    const server = createServer(app)
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
    const { port } = server.address()

    try {
        await callback(`http://127.0.0.1:${port}/ops`)
    }
    finally {
        await new Promise((resolve) => server.close(resolve))
    }
}

test("dashboard serves the UI and exposes every telemetry family it renders", async () => {
    await withDashboard(async (baseUrl) => {
        const htmlResponse = await fetch(baseUrl)
        assert.equal(htmlResponse.status, 200)
        const html = await htmlResponse.text()
        assert.match(html, /data-page-button="logs"/)
        assert.match(html, /data-page-button="metrics"/)

        const response = await fetch(`${baseUrl}/api/dashboard-data`)
        assert.equal(response.status, 200)
        const data = await response.json()

        assert.equal(data.workflows[0].name, "checkout")
        assert.deepEqual(data.workflows[0].latestExecution.steps.map((step) => step.stepName), ["reserve-stock", "charge-card"])
        assert.deepEqual(data.executions[0].steps.map((step) => step.stepName), ["reserve-stock", "charge-card"])
        assert.equal(data.flags[0].key, "checkout-v2")
        assert.equal(data.errors[0].message, "Card declined")
        assert.equal(data.traces[0].spans[0].name, "charge-card")
        assert.equal(data.logs[0].message, "checkout started")
        assert.match(data.metrics, /http_requests_total/)
    })
})

test("workflow detail, logs, and metrics endpoints return the same records used by the dashboard", async () => {
    await withDashboard(async (baseUrl) => {
        const workflowResponse = await fetch(`${baseUrl}/api/workflows/checkout`)
        assert.equal(workflowResponse.status, 200)
        const workflowData = await workflowResponse.json()
        assert.deepEqual(workflowData.executions[0].steps.map((step) => step.stepName), ["reserve-stock", "charge-card"])

        const logsResponse = await fetch(`${baseUrl}/api/logs?level=info&search=checkout`)
        assert.equal(logsResponse.status, 200)
        assert.equal((await logsResponse.json()).logs[0].message, "checkout started")

        const metricsResponse = await fetch(`${baseUrl}/api/metrics`)
        assert.equal(metricsResponse.status, 200)
        assert.match((await metricsResponse.json()).metrics, /http_requests_total/)
    })
})

test("dashboard AI client targets the server's ai-ask contract", async () => {
    const source = await (await import("node:fs/promises")).readFile(resolve(repoRoot, "packages/flowwatch/src/dashboard/static/dashboard.js"), "utf8")
    assert.match(source, /apiPath\("ai-ask"\)/)
    assert.match(source, /question: text/)
    assert.doesNotMatch(source, /apiPath\("ai-chat"\)/)
})
