import { Counter, Histogram, Registry, collectDefaultMetrics } from "prom-client"
import type { RequestHandler } from "express"

export interface MetricsEngine {
  middleware: RequestHandler
  handler: RequestHandler
  snapshot: () => Promise<string>
  counter: (name: string, help?: string) => Counter<string>
  histogram: (name: string, help?: string, buckets?: number[]) => Histogram<string>
}

export function createMetricsEngine(): MetricsEngine {
  const registry = new Registry()
  collectDefaultMetrics({ register: registry })

  const requestsTotal = new Counter({
    name: "http_requests_total",
    help: "Total number of HTTP requests",
    labelNames: ["method", "route", "status_code"],
    registers: [registry]
  })

  const requestDuration = new Histogram({
    name: "http_request_duration_seconds",
    help: "HTTP request duration in seconds",
    labelNames: ["method", "route"],
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
    registers: [registry]
  })

  const counters = new Map<string, Counter<string>>()
  const histograms = new Map<string, Histogram<string>>()

  const counter = (name: string, help = `Custom counter ${name}`) => {
    const existing = counters.get(name)
    if (existing) return existing

    const metric = new Counter({ name, help, registers: [registry] })
    counters.set(name, metric)
    return metric
  }

  const histogram = (name: string, help = `Custom histogram ${name}`, buckets = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5]) => {
    const existing = histograms.get(name)
    if (existing) return existing

    const metric = new Histogram({ name, help, buckets, registers: [registry] })
    histograms.set(name, metric)
    return metric
  }

  const middleware: RequestHandler = (req, res, next) => {
    const start = Date.now()
    res.on("finish", () => {
      const route = (req.route?.path as string | undefined) ?? req.path
      const duration = (Date.now() - start) / 1000
      requestsTotal.inc({ method: req.method, route, status_code: res.statusCode })
      requestDuration.observe({ method: req.method, route }, duration)
    })
    next()
  }

  const snapshot = () => registry.metrics()

  const handler: RequestHandler = async (_req, res) => {
    res.set("Content-Type", registry.contentType)
    res.send(await snapshot())
  }

  return { middleware, handler, snapshot, counter, histogram }
}
