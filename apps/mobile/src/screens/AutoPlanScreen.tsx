/**
 * 여행 계획하기: 예산·날짜·나라·도시·인원만 넣으면
 *   1) 항공편을 찾아 보여 주고 → 2) 고른 항공편 날짜로 호텔을 찾고 → 3) 호텔 기준 최적 경로 코스를 여러 개 만들어
 * 사용자는 보고 고르기만 한다. 고른 코스는 날짜·시간 순 일정으로 저장된다.
 *
 * 서버에 실제 검색 키(SerpApi)가 있으면 실제 항공·호텔·장소를, 없으면 예시 데이터(mockTravelProviders)를 쓴다 (liveProviders).
 */
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, Text, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import {
  DESTINATIONS,
  findDestination,
  isIsoDate,
  planBudget,
  planStops,
  courseItinerary,
  searchFlights,
  searchHotels,
  suggestCourses,
  tripDayCount,
  validatePlanRequest,
  type Course,
  type CourseDay,
  type CourseStop,
  type CourseTip,
  type FlightOffer,
  type HotelOffer,
  type PlanRequest,
  type Travel,
  type Place,
  type CityInfo,
  type StopEdit,
  stopAlternatives,
  editCourseStop,
  cityInfoFor, describePlanPrefs } from '@travel-one/core';
import { useApp } from '../store';
import { liveTravelProviders, type DataSource } from '../liveProviders';
import { won } from '../format';
import { Banner, Button, Card, Chip, Field, H, Row, Screen, Sub, s } from '../ui/kit';
import { ChoiceChip } from '../ui/StopsEditor';
import { PlaceDetail, type PlaceDetailTarget } from '../ui/PlaceDetail';
import { TransitSheet, type TransitRequest } from '../ui/TransitSheet';
import { EditStopSheet, type EditTarget } from '../ui/EditStop';
import { C } from '../ui/theme';
import { DateField } from '../ui/DateField';
import { CoachSpot, useCoachVariant } from '../ui/Coach';
import { useRecaps } from '../recaps';
import { useMemories } from '../memories';
import type { Nav, RootStack } from '../navigation';

const num = (v: string) => Number(v.replace(/[^\d]/g, '')) || 0;
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const todayIso = () => new Date().toISOString().slice(0, 10);
const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
const dur = (m: number) => `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}`;
const MODE_ICON: Record<Travel['mode'], string> = { 도보: '🚶', 대중교통: '🚇', 택시: '🚕' };
const MEAL: Record<NonNullable<CourseStop['meal']>, string> = { lunch: '점심', dinner: '저녁', snack: '간식' };

type Step = 'input' | 'flights' | 'hotels' | 'courses';

export function AutoPlanScreen() {
  const route = useRoute<RouteProp<RootStack, 'AutoPlan'>>();
  const fromTrip = !!route.params?.fromTrip;
  const { ledger: l, hasTrips, createTrip, refresh, showToast, auth, user } = useApp();
  /** 항공·호텔·장소가 실제 검색인지 예시인지 (화면 위에 표시). */
  const [sources, setSources] = useState<Partial<Record<'flights' | 'hotels' | 'places', DataSource>>>({});
  const providers = useMemo(() => liveTravelProviders(auth, !!user, (kind, src) => setSources((o) => (o[kind] === src ? o : { ...o, [kind]: src }))), [auth, user]);
  const { records, savePlanned, savePlaces, prefs } = useMemories();
  const { planPrefs } = useRecaps();
  const nav = useNavigation<Nav>();

  // 지금 여행에서 시작하면 그 여행의 첫 도시·날짜·인원·예산을 채워 둔다
  const first = fromTrip ? l.trip.stops?.[0] : undefined;
  const start0 = fromTrip ? l.trip.startDate : addDays(todayIso(), 30);
  const [country, setCountry] = useState<string | null>(first?.country ?? null);
  const [city, setCity] = useState(first?.city ?? '');
  const [customCity, setCustomCity] = useState('');
  const [start, setStart] = useState(start0);
  const [end, setEnd] = useState(fromTrip ? addDays(l.trip.startDate, l.trip.days - 1) : addDays(start0, 3));
  const [travelers, setTravelers] = useState(fromTrip ? l.trip.members.length : 2);
  const [budget, setBudget] = useState(fromTrip && l.budget.entry ? String(l.budget.entry.mode === 'group' ? l.budget.entry.amount : l.budget.entry.amount * l.trip.members.length) : '');

  const [step, setStep] = useState<Step>('input');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [req, setReq] = useState<PlanRequest | null>(null);
  const [flights, setFlights] = useState<FlightOffer[]>([]);
  const [flight, setFlight] = useState<FlightOffer | null>(null);
  const [hotels, setHotels] = useState<HotelOffer[]>([]);
  const [hotel, setHotel] = useState<HotelOffer | null>(null);
  const [courses, setCourses] = useState<Course[]>([]);
  const [openCourse, setOpenCourse] = useState<string | null>(null);
  /** 코스 고치기에 쓰는 이 도시 장소·정보. */
  const [cityPlaces, setCityPlaces] = useState<Place[]>([]);
  const [cityInfo, setCityInfo] = useState<CityInfo | null>(null);

  useEffect(() => {
    nav.setOptions({ title: { input: '여행 계획하기', flights: '1. 항공편 고르기', hotels: '2. 호텔 고르기', courses: '3. 코스 고르기' }[step] });
  }, [nav, step]);

  useCoachVariant(step === 'input' ? null : step);
  const dest = country ? findDestination(country) : undefined;
  const days = isIsoDate(start) && isIsoDate(end) ? tripDayCount(start, end) : 0;
  const draft: PlanRequest | null = country && city ? { country, city, startDate: start, endDate: end, travelers, budget: num(budget) } : null;
  const draftError = useMemo(() => {
    if (!draft) return null;
    try {
      validatePlanRequest(draft);
      return null;
    } catch (e) {
      return (e as Error).message;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(draft)]);

  const run = async (fn: () => Promise<void>) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message || '찾지 못했어요');
    } finally {
      setBusy(false);
    }
  };

  const findFlights = () =>
    run(async () => {
      if (!draft) return;
      const list = await searchFlights(draft, providers);
      setReq(draft);
      setFlights(list);
      setStep('flights');
    });

  const pickFlight = (f: FlightOffer) =>
    run(async () => {
      if (!req) return;
      setFlight(f);
      setHotels(await searchHotels(req, f, providers));
      setStep('hotels');
    });

  const pickHotel = (h: HotelOffer) =>
    run(async () => {
      if (!req || !flight) return;
      setHotel(h);
      const [list, pl, info] = await Promise.all([suggestCourses(req, flight, h, providers, records, planPrefs), providers.places.searchPlaces(req), providers.places.cityInfo(req)]);
      setCityPlaces(pl);
      setCityInfo(info);
      setCourses(list);
      setOpenCourse(list[0]?.id ?? null);
      setStep('courses');
    });

  const chooseCourse = (c: Course) => {
    if (!req || !flight || !hotel) return;
    setError(null);
    try {
      const items = courseItinerary(req, flight, hotel, c);
      const target = fromTrip ? l : createTrip({ stops: [{ country: req.country, city: req.city }], startDate: req.startDate, endDate: req.endDate, totalBudget: req.budget, budgetMode: req.travelers > 1 ? 'group' : 'personal', companions: Array.from({ length: req.travelers - 1 }, (_, i) => `동행 ${i + 1}`) });
      if (fromTrip) {
        // 날짜·도시를 바꿨으면 여행 정보도 맞춘다
        const changed = req.startDate !== l.trip.startDate || tripDayCount(req.startDate, req.endDate) !== l.trip.days || req.city !== first?.city || (l.trip.stops?.length ?? 0) !== 1;
        if (changed) {
          const d = tripDayCount(req.startDate, req.endDate);
          const currency = findDestination(req.country)?.currency;
          l.updateTrip({ startDate: req.startDate, days: d, stops: planStops([{ country: req.country, city: req.city }], d), ...(currency && currency !== l.trip.baseCurrency && !l.trip.localCurrencies.includes(currency) ? { localCurrencies: [...l.trip.localCurrencies, currency] } : {}) });
        }
      }
      // 이미 낸 일정·고정한 일정은 두고 나머지를 코스로 바꾼다
      for (const it of [...target.itinerary]) if (!it.isPaid && !it.isUserLocked) target.removeItineraryItem(it.id);
      for (const it of items) target.addItineraryItem(it);
      // 앱이 짜 준 일정을 남겨 두면, 여행이 끝난 뒤 유저가 바꾼 곳을 배워 다음 계획에 쓴다
      savePlanned(target.trip.tripId, items);
      savePlaces(target.trip.tripId, { country: req.country, city: req.city, hotel: { name: hotel.name, lat: hotel.lat, lng: hotel.lng }, stops: c.days.flatMap((d) => d.stops.map((x) => ({ ...x, day: d.day }))) });
      refresh();
      showToast({ text: `${c.title} 코스로 일정을 만들었어요 (${items.length}개)` });
      if (fromTrip || hasTrips) (nav.reset as unknown as (s: object) => void)({ index: 0, routes: [{ name: 'Tabs', state: { routes: [{ name: 'Plan' }] } }] });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const back = () => setStep(step === 'courses' ? 'hotels' : step === 'hotels' ? 'flights' : 'input');

  // 화면 위 ← 버튼, 안드로이드 뒤로, 브라우저 뒤로: 코스 → 호텔 → 항공 → 입력 순으로 한 단계씩 돌아간다
  useEffect(
    () =>
      nav.addListener('beforeRemove', (e) => {
        const t = e.data.action.type;
        if (step === 'input' || (t !== 'GO_BACK' && t !== 'POP')) return;
        e.preventDefault();
        setError(null);
        setStep((cur) => (cur === 'courses' ? 'hotels' : cur === 'hotels' ? 'flights' : 'input'));
      }),
    [nav, step],
  );

  return (
    <Screen>
      {step !== 'input' && req ? (
        <Card style={{ paddingVertical: 12 }}>
          <Row>
            <View style={{ flex: 1 }}>
              <Text style={[s.body, { fontWeight: '800' }]}>
                {findDestination(req.country)?.flag} {req.city} · {md(req.startDate)}~{md(req.endDate)} · {req.travelers}명
              </Text>
              <Sub>
                예산 {won(req.budget)}
                {flight ? ` · ✈️ ${flight.airline}` : ''}
                {hotel && step === 'courses' ? ` · 🏨 ${hotel.name}` : ''}
              </Sub>
            </View>
            <Button small kind="ghost" title="‹ 이전" onPress={back} testID="auto-back" />
          </Row>
          <StepDots step={step} />
        </Card>
      ) : null}

      {error ? <Banner text={error} /> : null}
      {busy ? <ActivityIndicator style={{ marginVertical: 16 }} /> : null}

      {step === 'input' ? (
        <>
          {fromTrip && (l.trip.stops?.length ?? 0) > 1 ? <Banner tone="review" text={`지금은 한 도시씩 추천해요. 코스를 고르면 이 여행은 고른 도시 하나로 바뀌어요 (지금: ${l.trip.stops!.map((x) => x.city).join(' → ')}).`} /> : null}
          {planPrefs ? <Banner tone="ok" text={`여행 돌아보기에서 고른 대로 짜요: ${describePlanPrefs(planPrefs).slice(0, 3).join(' · ')}`} /> : null}
          {prefs ? <Banner tone="review" text={`지난 여행 ${prefs.trips}번의 기록을 반영해 코스를 짜요 (하루 평균 ${prefs.stopsPerDay}곳${prefs.avoid.length ? `, 지난번에 뺀 곳 ${prefs.avoid.length}곳 제외` : ''}).`} /> : null}
          <CoachSpot id="form">
          <Card>
            <H>어디로 가요?</H>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {DESTINATIONS.map((d) => (
                <ChoiceChip
                  key={d.code}
                  label={`${d.flag} ${d.name}`}
                  on={country === d.code}
                  onPress={() => {
                    setCountry(d.code);
                    setCity(d.cities[0]?.name ?? '');
                  }}
                  testID={`auto-country-${d.code}`}
                />
              ))}
            </View>
            {dest ? (
              <>
                <Text style={[s.label, { marginTop: 12 }]}>도시</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {dest.cities.map((c) => (
                    <ChoiceChip key={c.name} label={c.name} on={city === c.name} onPress={() => setCity(c.name)} testID={`auto-city-${c.name}`} />
                  ))}
                  {city && !dest.cities.some((c) => c.name === city) ? <ChoiceChip label={city} on onPress={() => {}} /> : null}
                </View>
                <Row style={{ gap: 8, alignItems: 'flex-end', marginTop: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Field label="목록에 없으면 직접 입력" value={customCity} onChangeText={setCustomCity} placeholder="예: 가나자와" />
                  </View>
                  <View style={{ marginBottom: 12 }}>
                    <Button small kind="secondary" title="선택" disabled={!customCity.trim()} onPress={() => (setCity(customCity.trim().slice(0, 30)), setCustomCity(''))} />
                  </View>
                </Row>
              </>
            ) : null}
          </Card>
          </CoachSpot>

          <Card>
            <H>언제 가요?</H>
            <Row style={{ gap: 10, alignItems: 'flex-start' }}>
              <View style={{ flex: 1 }}>
                <DateField label="출발일" value={start} onChange={(v) => (setStart(v), setEnd(addDays(v, Math.max(1, days || 4) - 1)))} min={todayIso()} testID="auto-start" />
              </View>
              <View style={{ flex: 1 }}>
                <DateField label="돌아오는 날" value={end} onChange={setEnd} min={isIsoDate(start) ? start : todayIso()} testID="auto-end" />
              </View>
            </Row>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {[1, 2, 3, 4, 5].map((n) => (
                <ChoiceChip key={n} label={`${n}박 ${n + 1}일`} on={days === n + 1} onPress={() => isIsoDate(start) && setEnd(addDays(start, n))} />
              ))}
            </View>
          </Card>

          <Card>
            <H>몇 명, 얼마로?</H>
            <Row>
              <Text style={s.body}>인원 (나 포함)</Text>
              <Row style={{ gap: 12 }}>
                <Button small kind="secondary" title="−" onPress={() => setTravelers((n) => Math.max(1, n - 1))} testID="auto-minus" />
                <Text style={[s.body, s.num, { minWidth: 36, textAlign: 'center' }]}>{travelers}명</Text>
                <Button small kind="secondary" title="+" onPress={() => setTravelers((n) => Math.min(9, n + 1))} testID="auto-plus" />
              </Row>
            </Row>
            <View style={{ height: 12 }} />
            <Field label={`일행 ${travelers}명 전체 예산 (원) · 항공·숙박·현지 경비 포함`} value={budget} onChangeText={setBudget} keyboardType="number-pad" placeholder="3000000" testID="auto-budget" />
            {num(budget) > 0 ? <Sub>1인당 약 {won(Math.floor(num(budget) / travelers))}</Sub> : null}
          </Card>

          {draftError ? <Sub style={{ color: C.spent }}>{draftError}</Sub> : null}
          <CoachSpot id="search">
            <Button title="✈️ 항공편부터 찾아 줘" onPress={findFlights} disabled={!draft || !!draftError || busy} testID="auto-find" />
          </CoachSpot>
          <Sub>항공편을 고르면 그 날짜로 호텔을 찾고, 호텔에서 출발하는 최적 경로 코스를 여러 개 만들어 드려요. {user ? '서버에 실제 검색이 켜져 있으면 실제 항공권·호텔·장소로, 아니면 예시 데이터로 찾아요.' : '로그인하면 실제 검색을 쓸 수 있어요. 지금은 예시 데이터예요 (실제 예약·가격 아님).'}</Sub>
        </>
      ) : null}

      {step === 'flights' && req ? (
        <>
          <SourceBadge source={sources.flights} live="실제 항공권 · Google 항공권 검색 결과 (가격은 예약 때 바뀔 수 있어요)" />
          <Sub>왕복 항공편 {flights.length}개 · 추천순 (가격과 현지에서 보낼 수 있는 시간을 함께 봤어요)</Sub>
          {flights.map((f, fi) => (
            <Spot key={f.id} on={fi === 0}>
            <Card onPress={() => pickFlight(f)} testID={`flight-${f.id}`}>
              <Row>
                <Text style={[s.body, { fontWeight: '800', flex: 1 }]}>{f.airline}</Text>
                {f.tags.map((t) => (
                  <Chip key={t} label={t} tone={t === '추천' ? 'ok' : t === '최저가' ? 'review' : 'asset'} />
                ))}
              </Row>
              <Leg label="가는 편" leg={f.outbound} />
              <Leg label="오는 편" leg={f.inbound} />
              <Sub>
                {f.cabin} · {f.baggage}{f.seatsLeft ? ` · 남은 좌석 ${f.seatsLeft}` : ''}
              </Sub>
              <Row style={{ marginTop: 6 }}>
                <Sub>1인 {won(f.pricePerPerson)}</Sub>
                <Text style={[s.body, s.num]}>
                  {req.travelers}명 {won(f.totalPrice)} <Text style={s.sub}>(예산의 {Math.round((f.budgetShare ?? 0) * 100)}%)</Text>
                </Text>
              </Row>
            </Card>
            </Spot>
          ))}
        </>
      ) : null}

      {step === 'hotels' && req && flight ? (
        <>
          <Sub>
            {md(hotels[0]?.checkIn ?? req.startDate)} 체크인 ~ {md(hotels[0]?.checkOut ?? req.endDate)} 체크아웃 · {hotels[0]?.nights ?? 0}박 · 객실 {Math.ceil(req.travelers / 2)}개. 항공권을 빼고 남은 예산 {won(req.budget - flight.totalPrice)}의 절반 안이면 &apos;예산 안&apos;이에요.
          </Sub>
          <SourceBadge source={sources.hotels} live="실제 호텔 · Google 호텔 검색 결과 (1박 최저가 기준)" />
          {hotels.length === 0 ? <Banner text="이 항공편은 현지에서 묵는 밤이 없어요. 다른 항공편을 골라 주세요." /> : null}
          {hotels.map((h, hi) => (
            <Spot key={h.id} on={hi === 0}>
            <Card onPress={() => pickHotel(h)} testID={`hotel-${h.id}`}>
              <Row style={{ alignItems: 'flex-start', gap: 10 }}>
                <Text style={{ fontSize: 28 }}>{h.emoji}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={[s.body, { fontWeight: '800' }]}>{h.name}</Text>
                  <Sub>
                    {'★'.repeat(h.stars)} · 평점 {h.rating.toFixed(1)} ({h.reviewCount.toLocaleString('ko-KR')}) · 중심까지 {h.distanceKm}km
                  </Sub>
                  {h.areaNote ? <Sub>{h.area}: {h.areaNote}</Sub> : null}
                  <Sub>
                    {h.amenities.join(' · ')}
                    {h.freeCancel ? ' · 무료 취소' : ''}
                  </Sub>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 2 }}>
                    {h.tags.map((t) => (
                      <Chip key={t} label={t} tone={t === '추천' ? 'ok' : 'asset'} />
                    ))}
                    <Chip label={h.fitsBudget ? '예산 안' : '예산 초과'} tone={h.fitsBudget ? 'ok' : 'warn'} />
                  </View>
                </View>
              </Row>
              <Row style={{ marginTop: 6 }}>
                <Sub>1박 {won(h.nightlyRate)} × {h.nights}박 × {h.rooms}실</Sub>
                <Text style={[s.body, s.num]}>{won(h.totalPrice)}</Text>
              </Row>
            </Card>
            </Spot>
          ))}
        </>
      ) : null}

      {step === 'courses' && req && flight && hotel ? (
        <>
          <SourceBadge source={sources.places} live="실제 관광지·맛집·카페 · Google 지도 검색 결과 (평점·주소·영업시간)" />
          <Sub>{hotel.name}에서 출발해 가까운 곳끼리 묶고 이동이 가장 짧은 순서로 짰어요. 마음에 드는 코스를 골라 주세요.</Sub>
          {courses.map((c, ci) => (
            <Spot key={c.id} on={ci === 0}>
            <CourseCard first={ci === 0} c={c} req={req} flight={flight} hotel={hotel} open={openCourse === c.id} onToggle={() => setOpenCourse(openCourse === c.id ? null : c.id)} onChoose={() => chooseCourse(c)} fromTrip={fromTrip} places={cityPlaces} onEdit={(day, i, e) => cityInfo && setCourses((cs) => cs.map((x) => (x.id === c.id ? editCourseStop(x, day, i, e, { hotel, info: cityInfo, travelers: req.travelers }) : x)))} />
            </Spot>
          ))}
        </>
      ) : null}
    </Screen>
  );
}

/** 사용법이 가리킬 첫 항목만 감싼다. */
function Spot({ on, id = 'list', children }: { on: boolean; id?: string; children: React.ReactNode }) {
  return on ? <CoachSpot id={id}>{children}</CoachSpot> : <>{children}</>;
}

function StepDots({ step }: { step: Step }) {
  const steps: Array<[Step, string]> = [
    ['flights', '항공'],
    ['hotels', '호텔'],
    ['courses', '코스'],
  ];
  const at = steps.findIndex(([k]) => k === step);
  return (
    <Row style={{ gap: 6, marginTop: 8, justifyContent: 'flex-start' }}>
      {steps.map(([k, label], i) => (
        <Chip key={k} label={`${i < at ? '✓' : i + 1} ${label}`} tone={i === at ? 'review' : i < at ? 'ok' : 'default'} />
      ))}
    </Row>
  );
}

function Leg({ label, leg }: { label: string; leg: FlightOffer['outbound'] }) {
  const nextDay = leg.arriveAt.slice(0, 10) !== leg.departAt.slice(0, 10) ? ' (+1)' : '';
  return (
    <Row style={{ marginTop: 6, justifyContent: 'flex-start', gap: 8 }}>
      <Sub style={{ width: 44 }}>{label}</Sub>
      <View style={{ flex: 1 }}>
        <Text style={[s.body, s.num]}>
          {md(leg.departAt)} {leg.departAt.slice(11)} {leg.from} → {leg.arriveAt.slice(11)}
          {nextDay} {leg.to}
        </Text>
        <Sub>
          {leg.flightNo} · {dur(leg.durationMin)} · {leg.stops ? `경유 ${leg.stops}회` : '직항'}
        </Sub>
      </View>
    </Row>
  );
}

function CourseCard({ c, req, flight, hotel, open, onToggle, onChoose, fromTrip, first, places, onEdit }: { places: Place[]; onEdit: (day: number, index: number, e: StopEdit) => void; first?: boolean; c: Course; req: PlanRequest; flight: FlightOffer; hotel: HotelOffer; open: boolean; onToggle: () => void; onChoose: () => void; fromTrip: boolean }) {
  const b = planBudget(req, flight, hotel, c);
  const [tab, setTab] = useState<'days' | 'food' | 'info'>('days');
  const [detail, setDetail] = useState<PlaceDetailTarget | null>(null);
  const [openTip, setOpenTip] = useState<string | null>(null);
  const [edit, setEdit] = useState<EditTarget | null>(null);
  const [transit, setTransit] = useState<TransitRequest | null>(null);
  const hotelPt = { lat: hotel.lat, lng: hotel.lng, name: hotel.name, emoji: '🏨' };
  const showStop = (d: CourseDay, i: number) => {
    const st = d.stops[i];
    const pt = (x: CourseStop) => ({ lat: x.lat, lng: x.lng, name: x.name, emoji: x.emoji });
    const nx = d.stops[i + 1];
    setDetail({
      stop: st,
      from: i > 0 ? pt(d.stops[i - 1]) : hotelPt,
      next: nx ? { ...pt(nx), travel: nx.travel } : { ...hotelPt, travel: d.backToHotel },
      route: d.stops.map(pt),
      hotel: hotelPt,
      label: `${d.day + 1}일차 ${i + 1}번째`,
      city: req.city,
    });
  };
  const showPlace = (placeId?: string) => {
    for (const d of c.days) {
      const i = d.stops.findIndex((x) => x.placeId === placeId);
      if (i >= 0) return showStop(d, i);
    }
  };
  return (
    <Card testID={`course-${c.theme}`}>
      <PlaceDetail target={detail} onClose={() => setDetail(null)} />
      <TransitSheet req={transit} onClose={() => setTransit(null)} />
      <EditStopSheet target={edit} onClose={() => setEdit(null)} onApply={(e) => edit && onEdit(edit.day, edit.index, e)} />
      <Pressable onPress={onToggle} accessibilityRole="button">
        <Row>
          <Text style={[s.body, { fontWeight: '800', fontSize: 17, flex: 1 }]}>
            {c.emoji} {c.title}
          </Text>
          <Chip label={b.fits ? `예산 안 · ${won(b.remaining)} 남음` : `${won(-b.remaining)} 초과`} tone={b.fits ? 'ok' : 'warn'} />
        </Row>
        {c.recommended ? <Text style={[s.sub, { color: C.free, fontWeight: '700', marginTop: 2 }]}>⭐ {c.recommended}</Text> : null}
        <Sub>{c.summary}</Sub>
        <Sub style={{ marginTop: 4 }}>📍 {c.highlights.join(' · ')}</Sub>
        <Row style={{ marginTop: 8, gap: 8 }}>
          <Sub style={{ flex: 1 }}>
            항공 {won(b.flight)} + 숙박 {won(b.hotel)} + 현지 {won(b.activities)}
          </Sub>
          <Text style={[s.body, s.num]}>{won(b.total)}</Text>
        </Row>
        <Sub>
          이동 {c.totalDistanceKm}km · 맛집 {c.restaurants.length}곳 · 현지 경비 1인 {won(c.perPersonCost)} {open ? '▲' : '▼ 자세히'}
        </Sub>
      </Pressable>

      {open ? (
        <View style={{ marginTop: 10 }}>
          <Row style={{ gap: 6, justifyContent: 'flex-start' }}>
            <ChoiceChip label="날짜별 코스" on={tab === 'days'} onPress={() => setTab('days')} />
            <ChoiceChip label={`맛집 ${c.restaurants.length}`} on={tab === 'food'} onPress={() => setTab('food')} testID={`course-food-${c.theme}`} />
            <ChoiceChip label="여행 정보" on={tab === 'info'} onPress={() => setTab('info')} testID={`course-info-${c.theme}`} />
          </Row>

          {tab === 'days'
            ? c.days.map((d) => (
                <View key={d.day} style={{ marginTop: 12 }}>
                  <Text style={[s.body, { fontWeight: '800' }]}>
                    {d.day + 1}일차 {md(d.date)} · {d.title}
                  </Text>
                  {d.note ? <Sub>{d.note}</Sub> : null}
                  {d.stops.length === 0 ? <Sub>호텔에서 쉬거나 자유롭게 보내요.</Sub> : null}
                  {d.stops.map((st, i) => {
                    const prevEnd = i > 0 ? d.stops[i - 1].end : null;
                    const gap = prevEnd && st.travel ? toMin(st.start) - st.travel.minutes - toMin(prevEnd) : 0;
                    return (
                      <View key={`${st.placeId}-${i}`}>
                        {gap >= 90 ? <Sub style={{ marginLeft: 52, fontStyle: 'italic' }}>☕ 자유 시간 {dur(gap)}</Sub> : null}
                        {st.travel ? (
                          <Pressable
                            onPress={() => {
                              const from = i > 0 ? d.stops[i - 1] : hotelPt;
                              setTransit({ from: { lat: from.lat, lng: from.lng, name: from.name, emoji: from.emoji }, to: { lat: st.lat, lng: st.lng, name: st.name, emoji: st.emoji }, travel: st.travel!, city: req.city, fare: cityInfoFor(req.country, req.city).transitFare, label: `${d.day + 1}일차 ${i + 1}번째로 가는 길` });
                            }}
                            accessibilityRole="button"
                            accessibilityLabel="이동 방법 자세히 보기"
                            testID={`leg-${c.theme}-${d.day}-${i}`}
                            style={({ pressed }) => ({ marginLeft: 52, marginTop: 6, paddingVertical: 5, paddingHorizontal: 10, borderRadius: 10, borderWidth: 1, borderStyle: 'dashed', borderColor: C.line, backgroundColor: pressed ? C.tint : C.tint, flexDirection: 'row', alignItems: 'center', gap: 6 })}
                          >
                            <Text style={[s.sub, { flex: 1, color: C.ink }]}>
                              ┆ {i === 0 ? '🏨 호텔에서 ' : ''}{MODE_ICON[st.travel.mode]} {st.travel.mode} {st.travel.minutes}분{st.travel.km ? ` · ${st.travel.km}km` : ''}
                              {st.travel.cost ? ` · ${won(st.travel.cost)}` : ''}
                            </Text>
                            <Text style={[s.sub, { color: C.accent, fontWeight: '700' }]}>{st.travel.mode === '대중교통' ? '타는 곳·요금 ›' : '길·대안 ›'}</Text>
                          </Pressable>
                        ) : null}
                        {/* 시간대마다 한 칸씩 카드로 */}
                        <View style={{ flexDirection: 'row', gap: 10, marginTop: 6, padding: 10, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.soft2 }} testID={`slot-${c.theme}-${d.day}-${i}`}>
                          <View style={{ width: 52, alignItems: 'center', gap: 6 }}>
                            <Text style={[s.body, s.num, { fontWeight: '800', color: C.ink }]}>{st.start}</Text>
                            <Spot on={!!first && d.stops.length > 0 && i === 0 && d === c.days.find((x) => x.stops.length)} id="edit">
                            <Pressable onPress={() => setEdit({ stop: st, day: d.day, index: i, label: `${d.day + 1}일차 ${i + 1}번째`, alternatives: stopAlternatives(c, d.day, i, places) })} hitSlop={6} accessibilityRole="button" accessibilityLabel="이 일정 수정" testID={`edit-${c.theme}-${d.day}-${i}`} style={({ pressed }) => ({ paddingHorizontal: 9, paddingVertical: 4, borderRadius: 10, borderWidth: 1, borderColor: C.accent, backgroundColor: pressed ? C.tint : C.card })}>
                              <Text style={{ color: C.accent, fontWeight: '800', fontSize: 12 }}>수정</Text>
                            </Pressable>
                            </Spot>
                          </View>
                          <Pressable onPress={() => showStop(d, i)} accessibilityRole="button" testID={`stop-${c.theme}-${d.day}-${i}`} style={({ pressed }) => [{ flex: 1, flexDirection: 'row', alignItems: 'flex-start', gap: 6, borderRadius: 8 }, pressed && { opacity: 0.7 }]}>
                            <View style={{ flex: 1 }}>
                              <Text style={[s.body, { fontWeight: '700' }]}>
                                {st.emoji} {st.meal ? `${MEAL[st.meal]} · ` : ''}
                                {st.name}
                              </Text>
                              <Sub>
                                {[st.area, st.note, st.rating ? `★ ${st.rating}` : '', st.hours ? `🕘 ${st.hours}` : '', `~${st.end}`, st.cost ? `1인 ${won(st.cost)}` : '무료'].filter(Boolean).join(' · ')}
                              </Sub>
                              {st.tip ? <Sub style={{ color: C.accent }}>💡 {st.tip}</Sub> : null}
                            </View>
                            <Text style={[s.sub, { alignSelf: 'center' }]}>›</Text>
                          </Pressable>
                        </View>
                      </View>
                    );
                  })}
                  {d.backToHotel ? (
                    <Sub style={{ marginLeft: 52 }}>
                      🏨 호텔로 {MODE_ICON[d.backToHotel.mode]} {d.backToHotel.minutes}분
                    </Sub>
                  ) : null}
                </View>
              ))
            : null}

          {tab === 'food' ? (
            <View style={{ marginTop: 8 }}>
              {c.restaurants.length === 0 ? <Sub>이 도시는 아직 맛집 정보가 없어요. 근처 식당 예상 비용만 넣었어요.</Sub> : null}
              {c.restaurants.map((r) => (
                <Pressable key={r.placeId} onPress={() => showPlace(r.placeId)} accessibilityRole="button" testID={`food-${c.theme}-${r.placeId}`} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: C.soft }}>
                  <Text style={{ fontSize: 24 }}>{r.emoji}</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={[s.body, { fontWeight: '700' }]}>{r.name}</Text>
                    <Sub>{[r.note, r.area, r.rating ? `★ ${r.rating}` : '', r.hours ? `🕘 ${r.hours}` : ''].filter(Boolean).join(' · ')}</Sub>
                    {r.tip ? <Sub style={{ color: C.accent }}>💡 {r.tip}</Sub> : null}
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={[s.sub, s.num, { color: C.ink }]}>1인 {won(r.cost)}</Text>
                    {r.menu?.length ? <Sub>메뉴 {r.menu.length} ›</Sub> : <Sub>›</Sub>}
                  </View>
                </Pressable>
              ))}
            </View>
          ) : null}

          {tab === 'info' ? (
            <View style={{ marginTop: 8, gap: 6 }}>
              {c.tips.map((t) => (
                <TipRow key={t.title} t={t} open={openTip === t.title} onToggle={() => setOpenTip(openTip === t.title ? null : t.title)} theme={c.theme} />
              ))}
            </View>
          ) : null}

          <View style={{ marginTop: 12 }}>
            <Spot on={!!first} id="choose">
              <Button title={fromTrip ? '이 코스로 일정 바꾸기' : '이 코스로 여행 만들기'} onPress={onChoose} testID={`course-choose-${c.theme}`} />
            </Spot>
          </View>
          <Sub style={{ marginTop: 6 }}>{fromTrip ? '이미 낸 일정과 고정한 일정은 그대로 두고 나머지를 이 코스로 바꿔요.' : '항공·호텔·코스가 날짜·시간 순 일정으로 들어가요. 예약은 각 사이트에서 해 주세요.'}</Sub>
        </View>
      ) : null}
    </Card>
  );
}

function TipRow({ t, open, onToggle, theme }: { t: CourseTip; open: boolean; onToggle: () => void; theme: string }) {
  return (
    <Pressable onPress={onToggle} accessibilityRole="button" testID={`tip-${theme}-${t.title}`} style={{ paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: C.soft }}>
      <Row style={{ alignItems: 'flex-start', gap: 8 }}>
        <Text style={{ fontSize: 18, width: 24 }}>{t.icon}</Text>
        <View style={{ flex: 1 }}>
          <Text style={[s.body, { fontWeight: '700' }]}>{t.title}</Text>
          <Text style={s.body}>{t.text}</Text>
        </View>
        <Text style={s.sub}>{open ? '▲' : '▼'}</Text>
      </Row>
      {open ? (
        <View style={{ marginLeft: 32, marginTop: 6, gap: 4 }}>
          {(t.detail ?? []).map((x) => (
            <Sub key={x}>• {x}</Sub>
          ))}
          {(t.links ?? []).map((l) => (
            <Pressable key={l.url} onPress={() => Linking.openURL(l.url).catch(() => {})} accessibilityRole="link">
              <Text style={[s.body, { color: C.accent, fontWeight: '700' }]}>{l.label} ›</Text>
            </Pressable>
          ))}
          {!t.detail?.length && !t.links?.length ? <Sub>더 알려 드릴 내용이 없어요.</Sub> : null}
        </View>
      ) : null}
    </Pressable>
  );
}

const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** 실제 검색인지 예시인지 한 줄로. */
function SourceBadge({ source, live }: { source?: DataSource; live: string }) {
  if (!source) return null;
  return source === 'live' ? <Banner tone="ok" text={`✅ ${live}`} /> : <Banner tone="review" text="예시 데이터예요 (실제 가격·일정 아님). 서버에 실제 검색 키를 넣으면 바뀌어요." />;
}
