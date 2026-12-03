/**
 * 대중교통 상세 안내: 어디서 무엇(노선·번호)을 어느 방면으로 타고, 몇 정거장 가서, 어디서 갈아타고 내려서 어떻게 걷는지,
 * 요금과 놓쳤을 때 대안 두 개.
 *
 * - 실제 경로: 서버가 Google Routes API(대중교통, 키 GOOGLE_MAPS_API_KEY)로 받아 `parseGoogleTransit`으로 바꾼다.
 *   Google Routes는 출구 번호를 주지 않는다 → 출구는 도착역 안내판 기준 안내만 하고, 지어내지 않는다.
 * - 키가 없을 때: 예시 도시(도쿄·오사카)는 실제 역·노선 이름으로 만든 '예시 경로'(source: 'sample'),
 *   그 밖의 도시는 거리로 계산한 '추정'(source: 'estimate'). 화면에 꼭 표시한다.
 */
import { haversineKm, type Travel } from "./autoPlan.js";

type LatLng = { lat: number; lng: number };

export type TransitMode = "walk" | "subway" | "train" | "bus" | "tram" | "taxi";

export interface TransitLeg {
  mode: TransitMode;
  /** 노선 이름 (예: '도쿄 메트로 긴자선', '207번 버스'). */
  line?: string;
  /** 노선 색 (#rrggbb). */
  color?: string;
  /** 어느 방면 (예: '아사쿠사 방면'). */
  headsign?: string;
  /** 타는 곳 (역·정류장 이름). */
  from: string;
  /** 내리는 곳. */
  to: string;
  minutes: number;
  /** 정거장 수. */
  stops?: number;
  /** 몇 분마다 오는지. */
  everyMin?: number;
  /** 걷기 거리 (m). */
  meters?: number;
  /** 한 줄 안내 (예: '2번 출구로 나와 오른쪽'). */
  note?: string;
}

export interface TransitRoute {
  title: string;
  minutes: number;
  /** 1인 요금 (원). */
  fare: number;
  transfers: number;
  legs: TransitLeg[];
  /** 내릴 때 출구 안내. */
  exit?: string;
}

export interface TransitPlan {
  /** google: 실제 경로 · sample: 예시 데이터 · estimate: 거리로 추정. */
  source: "google" | "sample" | "estimate";
  best: TransitRoute;
  /** 놓쳤을 때 대안 (최대 2개). */
  alternatives: TransitRoute[];
  /** 화면에 보여 줄 주의 문구. */
  notice: string;
}

export interface TransitProvider {
  plan(
    from: LatLng & { name: string },
    to: LatLng & { name: string },
    opts: {
      city: string;
      departAt?: string;
      fare?: number;
      travelers?: number;
    },
  ): Promise<TransitPlan>;
}

// ───────────────────────── 예시 역·노선 (실제 이름, 정거장 순서는 대표 역만) ─────────────────────────

interface Line {
  name: string;
  short: string;
  mode: TransitMode;
  color: string;
  /** 대표 역 순서. 앞쪽 끝 / 뒤쪽 끝이 방면 이름. */
  stations: string[];
  everyMin: number;
  /** 대표 역 사이 평균 정거장 수. */
  stopsBetween: number[];
}

interface Station {
  name: string;
  lat: number;
  lng: number;
}

interface CityNet {
  stations: Station[];
  lines: Line[];
  /** 운영사가 다른 노선끼리 갈아타면 요금을 다시 낸다고 보고 더할 몫 (원). */
  transferFare: number;
}

const NETS: Record<string, CityNet> = {
  도쿄: {
    transferFare: 1500,
    stations: [
      { name: "우에노", lat: 35.7138, lng: 139.7773 },
      { name: "아사쿠사", lat: 35.7106, lng: 139.7976 },
      { name: "긴자", lat: 35.6717, lng: 139.765 },
      { name: "쓰키지", lat: 35.668, lng: 139.772 },
      { name: "신바시", lat: 35.6663, lng: 139.7583 },
      { name: "도쿄", lat: 35.6812, lng: 139.7671 },
      { name: "아키하바라", lat: 35.6984, lng: 139.7731 },
      { name: "신주쿠", lat: 35.6896, lng: 139.7006 },
      { name: "시부야", lat: 35.658, lng: 139.7016 },
      { name: "하라주쿠", lat: 35.6702, lng: 139.7027 },
      { name: "이케부쿠로", lat: 35.7295, lng: 139.7109 },
      { name: "롯폰기", lat: 35.6628, lng: 139.7314 },
      { name: "오시아게(스카이트리)", lat: 35.7101, lng: 139.8134 },
      { name: "다이바", lat: 35.6254, lng: 139.7714 },
    ],
    lines: [
      {
        name: "도쿄 메트로 긴자선",
        short: "G 긴자선",
        mode: "subway",
        color: "#f39700",
        stations: ["시부야", "긴자", "신바시", "우에노", "아사쿠사"],
        everyMin: 3,
        stopsBetween: [6, 1, 7, 3],
      },
      {
        name: "도쿄 메트로 히비야선",
        short: "H 히비야선",
        mode: "subway",
        color: "#9caeb7",
        stations: ["롯폰기", "긴자", "쓰키지", "아키하바라", "우에노"],
        everyMin: 4,
        stopsBetween: [4, 2, 4, 2],
      },
      {
        name: "JR 야마노테선",
        short: "JR 야마노테선",
        mode: "train",
        color: "#9acd32",
        stations: [
          "신바시",
          "도쿄",
          "아키하바라",
          "우에노",
          "이케부쿠로",
          "신주쿠",
          "하라주쿠",
          "시부야",
        ],
        everyMin: 4,
        stopsBetween: [2, 2, 2, 8, 4, 2, 1],
      },
      {
        name: "도에이 아사쿠사선",
        short: "A 아사쿠사선",
        mode: "subway",
        color: "#e85298",
        stations: ["신바시", "아사쿠사", "오시아게(스카이트리)"],
        everyMin: 6,
        stopsBetween: [7, 1],
      },
      {
        name: "유리카모메",
        short: "유리카모메",
        mode: "tram",
        color: "#1e50a2",
        stations: ["신바시", "다이바"],
        everyMin: 6,
        stopsBetween: [7],
      },
    ],
  },
  오사카: {
    transferFare: 1200,
    stations: [
      { name: "우메다(오사카)", lat: 34.7025, lng: 135.4959 },
      { name: "신사이바시", lat: 34.675, lng: 135.5007 },
      { name: "난바", lat: 34.6666, lng: 135.5011 },
      { name: "닛폰바시", lat: 34.6658, lng: 135.5062 },
      { name: "도부쓰엔마에", lat: 34.65, lng: 135.506 },
      { name: "덴노지", lat: 34.6466, lng: 135.5133 },
      { name: "다니마치욘초메", lat: 34.6825, lng: 135.5175 },
      { name: "모리노미야", lat: 34.6807, lng: 135.5338 },
      { name: "오사카코", lat: 34.655, lng: 135.4357 },
      { name: "니시쿠조", lat: 34.683, lng: 135.466 },
      { name: "유니버설시티", lat: 34.6677, lng: 135.4352 },
    ],
    lines: [
      {
        name: "Osaka Metro 미도스지선",
        short: "M 미도스지선",
        mode: "subway",
        color: "#e5171f",
        stations: [
          "우메다(오사카)",
          "신사이바시",
          "난바",
          "도부쓰엔마에",
          "덴노지",
        ],
        everyMin: 3,
        stopsBetween: [3, 1, 2, 1],
      },
      {
        name: "JR 오사카순환선",
        short: "JR 순환선",
        mode: "train",
        color: "#f08200",
        stations: ["니시쿠조", "우메다(오사카)", "모리노미야", "덴노지"],
        everyMin: 5,
        stopsBetween: [2, 6, 3],
      },
      {
        name: "Osaka Metro 주오선",
        short: "C 주오선",
        mode: "subway",
        color: "#019a66",
        stations: ["오사카코", "다니마치욘초메", "모리노미야"],
        everyMin: 5,
        stopsBetween: [6, 1],
      },
      {
        name: "Osaka Metro 사카이스지선",
        short: "K 사카이스지선",
        mode: "subway",
        color: "#814721",
        stations: ["닛폰바시", "도부쓰엔마에"],
        everyMin: 6,
        stopsBetween: [1],
      },
      {
        name: "Osaka Metro 센니치마에선",
        short: "S 센니치마에선",
        mode: "subway",
        color: "#e44d93",
        stations: ["난바", "닛폰바시"],
        everyMin: 7,
        stopsBetween: [1],
      },
      {
        name: "Osaka Metro 다니마치선",
        short: "T 다니마치선",
        mode: "subway",
        color: "#522886",
        stations: ["다니마치욘초메", "덴노지"],
        everyMin: 5,
        stopsBetween: [4],
      },
      {
        name: "JR 유메사키선",
        short: "JR 유메사키선",
        mode: "train",
        color: "#2a5caa",
        stations: ["니시쿠조", "유니버설시티"],
        everyMin: 8,
        stopsBetween: [2],
      },
    ],
  },
};

/** 이 도시에 예시 노선 데이터가 있는지. */
export const hasSampleTransit = (city: string) => !!NETS[city];

const WALK_KMH = 4.5;
const walkMin = (km: number) =>
  Math.max(2, Math.round((km * 1.3 * 60) / WALK_KMH));
const round100 = (n: number) => Math.round(n / 100) * 100;

function nearest(
  net: CityNet,
  p: LatLng,
  n = 2,
): Array<{ st: Station; km: number }> {
  return net.stations
    .map((st) => ({ st, km: haversineKm(st, p) }))
    .sort((a, b) => a.km - b.km)
    .slice(0, n);
}

interface Ride {
  line: Line;
  from: string;
  to: string;
}

function rideLeg(r: Ride): TransitLeg {
  const i = r.line.stations.indexOf(r.from);
  const j = r.line.stations.indexOf(r.to);
  const [a, b] = i < j ? [i, j] : [j, i];
  const stops = r.line.stopsBetween.slice(a, b).reduce((x, y) => x + y, 0);
  const terminal =
    i < j ? r.line.stations[r.line.stations.length - 1] : r.line.stations[0];
  return {
    mode: r.line.mode,
    line: r.line.name,
    color: r.line.color,
    headsign: `${terminal} 방면`,
    from: `${r.from}역`,
    to: `${r.to}역`,
    minutes: Math.max(2, Math.round(stops * 2.2)),
    stops,
    everyMin: r.line.everyMin,
  };
}

/** 두 역 사이 직통 또는 한 번 환승 경로 (짧은 순). */
function railOptions(net: CityNet, a: string, b: string): Ride[][] {
  if (a === b) return [];
  const out: Ride[][] = [];
  for (const l of net.lines)
    if (l.stations.includes(a) && l.stations.includes(b))
      out.push([{ line: l, from: a, to: b }]);
  for (const l1 of net.lines) {
    if (!l1.stations.includes(a)) continue;
    for (const l2 of net.lines) {
      if (l2 === l1 || !l2.stations.includes(b)) continue;
      for (const x of l1.stations)
        if (x !== a && x !== b && l2.stations.includes(x))
          out.push([
            { line: l1, from: a, to: x },
            { line: l2, from: x, to: b },
          ]);
    }
  }
  const len = (rs: Ride[]) =>
    rs.reduce((s, r) => s + rideLeg(r).minutes, 0) + (rs.length - 1) * 6;
  return out.sort((p, q) => len(p) - len(q));
}

function walkLeg(
  from: string,
  to: string,
  km: number,
  note?: string,
): TransitLeg {
  return {
    mode: "walk",
    from,
    to,
    minutes: walkMin(km),
    meters: Math.round(km * 1300),
    ...(note ? { note } : {}),
  };
}

function taxiRoute(
  from: LatLng & { name: string },
  to: LatLng & { name: string },
  travelers: number,
): TransitRoute {
  const km = Math.round(haversineKm(from, to) * 1.3 * 10) / 10;
  const minutes = Math.round(8 + (km / 25) * 60);
  const fare = round100(
    (3000 + km * 1200) / Math.min(4, Math.max(1, travelers)),
  );
  return {
    title: "택시",
    minutes,
    fare,
    transfers: 0,
    legs: [
      {
        mode: "taxi",
        from: from.name,
        to: to.name,
        minutes,
        note: `약 ${km}km · 일행 ${travelers}명이 나눠 내면 1인 약 ${fare.toLocaleString("ko-KR")}원`,
      },
    ],
  };
}

function walkRoute(
  from: LatLng & { name: string },
  to: LatLng & { name: string },
): TransitRoute {
  const km = haversineKm(from, to);
  return {
    title: "걸어가기",
    minutes: walkMin(km),
    fare: 0,
    transfers: 0,
    legs: [walkLeg(from.name, to.name, km)],
  };
}

/** 키 없이 쓰는 예시·추정 경로. */
export function sampleTransitPlan(
  from: LatLng & { name: string },
  to: LatLng & { name: string },
  opts: { city: string; fare?: number; travelers?: number },
): TransitPlan {
  const travelers = opts.travelers ?? 1;
  const fare = opts.fare ?? 2000;
  const net = NETS[opts.city];
  const direct = haversineKm(from, to);
  const routes: TransitRoute[] = [];

  if (net) {
    const seen = new Set<string>();
    for (const a of nearest(net, from)) {
      for (const b of nearest(net, to)) {
        for (const rides of railOptions(net, a.st.name, b.st.name).slice(
          0,
          2,
        )) {
          const key = rides
            .map((r) => `${r.line.name}:${r.from}>${r.to}`)
            .join("|");
          if (seen.has(key)) continue;
          seen.add(key);
          const legs: TransitLeg[] = [
            walkLeg(
              from.name,
              `${a.st.name}역`,
              a.km,
              `${a.st.name}역 개찰구까지`,
            ),
          ];
          rides.forEach((r, i) => {
            if (i > 0)
              legs.push({
                mode: "walk",
                from: `${r.from}역`,
                to: `${r.from}역`,
                minutes: 5,
                meters: 250,
                note: `${r.line.short} 타는 곳으로 갈아타기 (역 안 '${r.line.short}' 안내판을 따라가요)`,
              });
            legs.push(rideLeg(r));
          });
          legs.push(walkLeg(`${b.st.name}역`, to.name, b.km));
          const operators = new Set(
            rides.map((r) => r.line.name.split(" ")[0]),
          );
          const f = fare + (operators.size - 1) * net.transferFare;
          routes.push({
            title: rides.map((r) => r.line.short).join(" → "),
            minutes: legs.reduce((s, l) => s + l.minutes, 0),
            fare: f,
            transfers: rides.length - 1,
            legs,
            exit: `${b.st.name}역에서 '${to.name}' 방향 출구 안내판을 따라 나가요`,
          });
        }
      }
    }
    routes.sort((p, q) => p.minutes - q.minutes);
  }

  if (!routes.length) {
    // 예시 노선이 없는 도시: 거리로 추정한 한 번 타기
    const km = Math.round(direct * 1.3 * 10) / 10;
    const ride = Math.max(4, Math.round((km / 22) * 60));
    routes.push({
      title: "지하철·버스 (추정)",
      minutes: ride + 10,
      fare,
      transfers: km >= 8 ? 1 : 0,
      legs: [
        walkLeg(from.name, "가까운 역·정류장", 0.4),
        {
          mode: "subway",
          from: "가까운 역·정류장",
          to: `${to.name} 근처 역·정류장`,
          minutes: ride,
          note: km >= 8 ? "한 번 갈아탈 수 있어요" : undefined,
        },
        walkLeg(`${to.name} 근처 역·정류장`, to.name, 0.4),
      ],
    });
  }

  const best = routes[0];
  // 놓쳤을 때 대안 두 개: 같은 경로 다음 차 → 다른 노선 → (가까우면) 걷기 / 택시
  const firstRide = best.legs.find((l) => l.everyMin);
  const alternatives = [
    firstRide
      ? {
          ...best,
          title: `다음 차 타기 (${firstRide.everyMin}분쯤 뒤)`,
          minutes: best.minutes + (firstRide.everyMin ?? 5),
        }
      : null,
    routes[1] ? { ...routes[1], title: `다른 노선: ${routes[1].title}` } : null,
    direct <= 2.2 ? walkRoute(from, to) : taxiRoute(from, to, travelers),
  ]
    .filter((r): r is TransitRoute => !!r)
    .slice(0, 2);

  return {
    source: net ? "sample" : "estimate",
    best,
    alternatives,
    notice: net
      ? "예시 경로예요: 역·노선 이름은 실제지만 소요 시간·정거장 수·요금은 대략이에요. 실제 시간표·출구 번호는 경로 API 연결 후 정확해져요."
      : "이 도시는 아직 노선 데이터가 없어 거리로 추정했어요. 경로 API를 연결하면 실제 노선·정류장·요금이 나와요.",
  };
}

// ───────────────────────── Google Routes (대중교통) 응답 → TransitPlan ─────────────────────────

interface GStep {
  travelMode?: string;
  staticDuration?: string;
  distanceMeters?: number;
  navigationInstruction?: { instructions?: string };
  transitDetails?: {
    stopDetails?: {
      departureStop?: { name?: string };
      arrivalStop?: { name?: string };
    };
    headsign?: string;
    headway?: string;
    stopCount?: number;
    transitLine?: {
      name?: string;
      nameShort?: string;
      color?: string;
      vehicle?: { type?: string };
    };
  };
}
interface GRoute {
  duration?: string;
  legs?: Array<{ steps?: GStep[] }>;
  travelAdvisory?: {
    transitFare?: { currencyCode?: string; units?: string; nanos?: number };
  };
}

const secs = (d?: string) => Number((d ?? "0s").replace("s", "")) || 0;
const VEHICLE: Record<string, TransitMode> = {
  SUBWAY: "subway",
  METRO_RAIL: "subway",
  HEAVY_RAIL: "train",
  COMMUTER_TRAIN: "train",
  HIGH_SPEED_TRAIN: "train",
  RAIL: "train",
  LONG_DISTANCE_TRAIN: "train",
  BUS: "bus",
  INTERCITY_BUS: "bus",
  TROLLEYBUS: "bus",
  TRAM: "tram",
  MONORAIL: "tram",
  LIGHT_RAIL: "tram",
};

/** Google Routes computeRoutes(TRANSIT) 응답을 바꾼다. toKrw: 현지 통화 → 원. */
export function parseGoogleTransit(
  body: { routes?: GRoute[] },
  from: { name: string },
  to: { name: string },
  toKrw: (amount: number, currency: string) => number = (a) => a,
): TransitPlan | null {
  const routes = (body.routes ?? []).map((r): TransitRoute => {
    const legs: TransitLeg[] = [];
    let prev = from.name;
    const steps = (r.legs ?? []).flatMap((l) => l.steps ?? []);
    for (const s of steps) {
      const min = Math.max(1, Math.round(secs(s.staticDuration) / 60));
      const td = s.transitDetails;
      if (s.travelMode === "TRANSIT" && td) {
        const dep = td.stopDetails?.departureStop?.name ?? "";
        const arr = td.stopDetails?.arrivalStop?.name ?? "";
        const line = td.transitLine;
        legs.push({
          mode: VEHICLE[line?.vehicle?.type ?? ""] ?? "bus",
          line: [line?.nameShort, line?.name].filter(Boolean).join(" "),
          color: line?.color,
          headsign: td.headsign ? `${td.headsign} 방면` : undefined,
          from: dep,
          to: arr,
          minutes: min,
          stops: td.stopCount,
          everyMin: td.headway ? Math.round(secs(td.headway) / 60) : undefined,
        });
        prev = arr;
      } else {
        // 걷기 단계는 이어 붙인다
        const last = legs[legs.length - 1];
        if (last?.mode === "walk") {
          last.minutes += min;
          last.meters = (last.meters ?? 0) + (s.distanceMeters ?? 0);
        } else
          legs.push({
            mode: "walk",
            from: prev,
            to: "",
            minutes: min,
            meters: s.distanceMeters,
            note: s.navigationInstruction?.instructions,
          });
      }
    }
    // 걷기의 도착지는 다음 탈것의 출발지 (마지막은 목적지)
    legs.forEach((l, i) => {
      if (l.mode === "walk" && !l.to) l.to = legs[i + 1]?.from ?? to.name;
    });
    const f = r.travelAdvisory?.transitFare;
    const fare = f
      ? Math.round(
          toKrw(
            Number(f.units ?? 0) + (f.nanos ?? 0) / 1e9,
            f.currencyCode ?? "KRW",
          ),
        )
      : 0;
    const rides = legs.filter((l) => l.mode !== "walk");
    const lastRide = rides[rides.length - 1];
    return {
      title: rides.map((l) => l.line || l.mode).join(" → ") || "걸어가기",
      minutes: Math.round(secs(r.duration) / 60),
      fare,
      transfers: Math.max(0, rides.length - 1),
      legs,
      ...(lastRide
        ? {
            exit: `${lastRide.to}에서 '${to.name}' 방향 출구 안내판을 따라 나가요`,
          }
        : {}),
    };
  });
  if (!routes.length) return null;
  return {
    source: "google",
    best: routes[0],
    alternatives: routes.slice(1, 3),
    notice:
      "Google 지도 대중교통 경로예요. 출구 번호는 Google이 주지 않아 역 안내판을 확인해 주세요.",
  };
}

/** 코스의 이동(Travel)을 상세 안내로. 대중교통이 아니어도 대안까지 같이 만든다. */
export function planFromTravel(
  from: LatLng & { name: string },
  to: LatLng & { name: string },
  travel: Travel,
  opts: { city: string; fare?: number; travelers?: number },
): TransitPlan {
  const plan = sampleTransitPlan(from, to, opts);
  if (travel.mode === "도보") {
    // 걷는 구간의 대안: 걷기보다 빠른 대중교통이 있으면 그것, 그리고 택시 (비·짐이 많을 때)
    const w = walkRoute(from, to);
    const ride =
      plan.best.legs.some((l) => l.mode !== "walk") &&
      plan.best.minutes < w.minutes
        ? [{ ...plan.best, title: `대중교통: ${plan.best.title}` }]
        : [];
    return {
      ...plan,
      best: w,
      alternatives: [...ride, taxiRoute(from, to, opts.travelers ?? 1)].slice(
        0,
        2,
      ),
    };
  }
  if (travel.mode === "택시") {
    const t = taxiRoute(from, to, opts.travelers ?? 1);
    return {
      ...plan,
      best: t,
      alternatives: [plan.best, ...plan.alternatives]
        .filter((r) => r.title !== "택시")
        .slice(0, 2),
    };
  }
  return plan;
}
