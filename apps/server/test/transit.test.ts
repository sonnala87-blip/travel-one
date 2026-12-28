import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";

const q =
  "fromLat=35.7148&fromLng=139.7731&fromName=%EC%9A%B0%EC%97%90%EB%85%B8&toLat=35.6595&toLng=139.7005&toName=%EC%8B%9C%EB%B6%80%EC%95%BC";
const get = (app: ReturnType<typeof buildApp>, url: string, auth = true) =>
  app.inject({
    method: "GET",
    url,
    headers: auth ? { authorization: "Bearer dev-me" } : {},
  });

describe("GET /api/v1/transit", () => {
  it("키가 없으면 501 (앱은 예시 경로를 쓴다)", async () => {
    const app = buildApp({ googleMapsKey: "" });
    expect((await get(app, `/api/v1/transit?${q}`)).statusCode).toBe(501);
    expect((await get(app, "/api/v1/transit?fromLat=1")).statusCode).toBe(400);
  });

  it("키가 있으면 Google Routes(대중교통)를 불러 바꿔 준다", async () => {
    let sent: {
      url: string;
      headers: Record<string, string>;
      body: any;
    } | null = null;
    const fakeFetch = (async (url: string, init: RequestInit) => {
      sent = {
        url,
        headers: init.headers as Record<string, string>,
        body: JSON.parse(String(init.body)),
      };
      return new Response(
        JSON.stringify({
          routes: [
            {
              duration: "1500s",
              travelAdvisory: {
                transitFare: { currencyCode: "JPY", units: "210" },
              },
              legs: [
                {
                  steps: [
                    {
                      travelMode: "WALK",
                      staticDuration: "300s",
                      distanceMeters: 350,
                    },
                    {
                      travelMode: "TRANSIT",
                      staticDuration: "1200s",
                      transitDetails: {
                        stopDetails: {
                          departureStop: { name: "우에노" },
                          arrivalStop: { name: "시부야" },
                        },
                        headsign: "시부야",
                        stopCount: 14,
                        transitLine: {
                          name: "긴자선",
                          vehicle: { type: "SUBWAY" },
                        },
                      },
                    },
                  ],
                },
              ],
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as unknown as typeof fetch;
    const app = buildApp({ googleMapsKey: "test-key", fetch: fakeFetch });
    const r = await get(app, `/api/v1/transit?${q}`);
    expect(r.statusCode).toBe(200);
    const plan = r.json();
    expect(plan.source).toBe("google");
    expect(plan.best.legs[1]).toMatchObject({
      mode: "subway",
      line: "긴자선",
      from: "우에노",
      to: "시부야",
      headsign: "시부야 방면",
    });
    expect(plan.best.fare).toBeGreaterThan(0);
    expect(sent!.url).toContain("computeRoutes");
    expect(sent!.headers["X-Goog-Api-Key"]).toBe("test-key");
    expect(sent!.body.travelMode).toBe("TRANSIT");
    expect(sent!.body.computeAlternativeRoutes).toBe(true);
    // 로그인해야 부를 수 있다
    expect((await get(app, `/api/v1/transit?${q}`, false)).statusCode).toBe(
      401,
    );
  });
});
