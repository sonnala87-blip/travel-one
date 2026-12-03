import { describe, expect, it } from "vitest";
import {
  hasSampleTransit,
  parseGoogleTransit,
  planFromTravel,
  sampleTransitPlan,
} from "../src/index.js";

const ueno = { name: "우에노 공원·아메요코", lat: 35.7148, lng: 139.7731 };
const sensoji = { name: "센소지·나카미세", lat: 35.7148, lng: 139.7967 };
const shibuya = { name: "시부야 스크램블", lat: 35.6595, lng: 139.7005 };

describe("대중교통 상세 안내", () => {
  it("예시 도시: 실제 역·노선 이름으로 타는 곳·방면·정거장·요금과 대안 두 개", () => {
    expect(hasSampleTransit("도쿄")).toBe(true);
    const p = sampleTransitPlan(ueno, shibuya, { city: "도쿄", fare: 2000 });
    expect(p.source).toBe("sample");
    expect(p.notice).toContain("예시");
    const ride = p.best.legs.find((l) => l.mode !== "walk")!;
    expect(ride.line).toBeTruthy();
    expect(ride.headsign).toMatch(/방면$/);
    expect(ride.from).toMatch(/역$/);
    expect(ride.stops).toBeGreaterThan(0);
    expect(ride.everyMin).toBeGreaterThan(0);
    expect(p.best.fare).toBeGreaterThanOrEqual(2000);
    expect(p.best.exit).toContain("안내판");
    expect(p.best.exit).not.toMatch(/\d+번 출구/);
    expect(p.alternatives).toHaveLength(2);
    expect(p.alternatives[0].title).toContain("다음 차");
  });

  it("가까운 곳은 긴자선 직통, 걷기도 대안에 들어간다", () => {
    const p = sampleTransitPlan(ueno, sensoji, { city: "도쿄" });
    expect(
      p.best.legs.some(
        (l) =>
          l.line === "도쿄 메트로 긴자선" && l.headsign === "아사쿠사 방면",
      ),
    ).toBe(true);
    const walk = planFromTravel(
      ueno,
      sensoji,
      { mode: "도보", minutes: 25, km: 2, cost: 0 },
      { city: "도쿄" },
    );
    expect(walk.best.title).toBe("걸어가기");
    expect(walk.alternatives.some((a) => a.title === "택시")).toBe(true);
  });

  it("노선 데이터가 없는 도시는 추정이라고 밝힌다", () => {
    const p = sampleTransitPlan(
      { name: "A", lat: 43.06, lng: 141.35 },
      { name: "B", lat: 43.08, lng: 141.34 },
      { city: "삿포로" },
    );
    expect(p.source).toBe("estimate");
    expect(p.notice).toContain("추정");
    expect(p.alternatives.length).toBeGreaterThanOrEqual(1);
  });

  it("Google Routes 응답을 읽는다", () => {
    const body = {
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
                  staticDuration: "240s",
                  distanceMeters: 300,
                },
                {
                  travelMode: "WALK",
                  staticDuration: "60s",
                  distanceMeters: 50,
                },
                {
                  travelMode: "TRANSIT",
                  staticDuration: "900s",
                  transitDetails: {
                    stopDetails: {
                      departureStop: { name: "우에노" },
                      arrivalStop: { name: "시부야" },
                    },
                    headsign: "시부야",
                    headway: "180s",
                    stopCount: 14,
                    transitLine: {
                      name: "긴자선",
                      nameShort: "G",
                      color: "#f39700",
                      vehicle: { type: "SUBWAY" },
                    },
                  },
                },
                {
                  travelMode: "WALK",
                  staticDuration: "300s",
                  distanceMeters: 400,
                },
              ],
            },
          ],
        },
        {
          duration: "1800s",
          legs: [
            {
              steps: [
                {
                  travelMode: "TRANSIT",
                  staticDuration: "1800s",
                  transitDetails: {
                    transitLine: {
                      name: "야마노테선",
                      vehicle: { type: "HEAVY_RAIL" },
                    },
                  },
                },
              ],
            },
          ],
        },
      ],
    };
    const p = parseGoogleTransit(body, ueno, shibuya, (a, c) =>
      c === "JPY" ? a * 9 : a,
    )!;
    expect(p.source).toBe("google");
    expect(p.best.minutes).toBe(25);
    expect(p.best.fare).toBe(1890);
    expect(p.best.legs.map((l) => l.mode)).toEqual(["walk", "subway", "walk"]);
    expect(p.best.legs[0]).toMatchObject({
      minutes: 5,
      meters: 350,
      to: "우에노",
    });
    expect(p.best.legs[1]).toMatchObject({
      line: "G 긴자선",
      headsign: "시부야 방면",
      stops: 14,
      everyMin: 3,
    });
    expect(p.best.legs[2].to).toBe("시부야 스크램블");
    expect(p.alternatives).toHaveLength(1);
    expect(parseGoogleTransit({ routes: [] }, ueno, shibuya)).toBeNull();
  });
});
