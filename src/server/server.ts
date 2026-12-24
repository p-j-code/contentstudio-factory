import { createServer, type Server } from "node:http";
import { UnknownBrandError } from "../brand/brands.ts";
import { errorText, log } from "../log.ts";
import { SeriesBusyError } from "../series/runner.ts";
import { InvalidSeriesError } from "../state/series.ts";
import { HttpError, matchPath, ok, readJson, secretMatches, sendJson, type Route } from "./http.ts";
import { createRoutes, type ApiDeps } from "./routes.ts";

export const SECRET_HEADER = "x-contentstudio-control-secret";
const MIN_SECRET_LENGTH = 16;

function statusOf(err: unknown): number {
  if (err instanceof HttpError) return err.status;
  if (err instanceof UnknownBrandError || err instanceof InvalidSeriesError) return 400;
  return err instanceof SeriesBusyError ? 409 : 500;
}

function findRoute(routes: Route[], method: string, pathname: string) {
  const fitting = routes.flatMap((route) => {
    const params = matchPath(route.path, pathname);
    return params ? [{ route, params }] : [];
  });
  if (fitting.length === 0) throw new HttpError(404, "there is no such route");
  const found = fitting.find(({ route }) => route.method === method);
  if (!found) throw new HttpError(405, `use ${fitting.map(({ route }) => route.method).join(" or ")}`);
  return found;
}

export function createControlServer(deps: ApiDeps, secret: string): Server {
  // The API can publish posts, so there is no way to run it without a secret.
  if (secret.length < MIN_SECRET_LENGTH) throw new Error(`FACTORY_CONTROL_SECRET needs at least ${MIN_SECRET_LENGTH} characters`);
  const routes = createRoutes(deps);

  return createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? "/", "http://localhost");
      try {
        if (url.pathname === "/health") {
          deps.db.prepare("SELECT 1").get();
          await deps.queues.ping();
          return sendJson(res, ok({ ok: true }));
        }
        if (!secretMatches(req.headers[SECRET_HEADER], secret)) throw new HttpError(401, `the ${SECRET_HEADER} header is missing or wrong`);
        const { route, params } = findRoute(routes, req.method ?? "GET", url.pathname);
        const key = req.headers["idempotency-key"];
        sendJson(
          res,
          await route.handle({
            params,
            query: url.searchParams,
            body: route.method === "POST" ? await readJson(req) : {},
            idempotencyKey: Array.isArray(key) ? key[0] : key,
          }),
        );
      } catch (err) {
        const status = url.pathname === "/health" ? 503 : statusOf(err);
        if (status >= 500) log.error("api", `${req.method} ${url.pathname} failed`, { error: errorText(err) });
        // Details of an unexpected error belong in the log, not in the answer.
        sendJson(res, { status, body: { error: status >= 500 && !(err instanceof HttpError) ? "something went wrong, see the log" : errorText(err) } });
      }
    })();
  });
}
