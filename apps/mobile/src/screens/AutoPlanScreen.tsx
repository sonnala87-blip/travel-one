/**
 * 여행 계획하기: 예산·날짜·나라·도시·인원만 넣으면
 *   1) 항공편을 찾아 보여 주고 → 2) 고른 항공편 날짜로 호텔을 찾고 → 3) 호텔 기준 최적 경로 코스를 여러 개 만들어
 * 사용자는 보고 고르기만 한다. 고른 코스는 날짜·시간 순 일정으로 저장된다.
 *
 * 서버에 실제 검색 키(SerpApi)가 있으면 실제 항공·호텔·장소를, 없으면 예시 데이터(mockTravelProviders)를 쓴다 (liveProviders).
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, Text, View } from 'react-native';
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
  cityInfoFor, describePlanPrefs,
  classifyCourses,
  classifyFlights,
  classifyHotels,
  courseSortValue,
  filterSort,
  flightSortValue,
  hotelSortValue,
  ownFlight,
  ownHotel,
  flightBookingUrl,
  hotelBookingUrl,
  domesticTransport,
  isDomesticGround,
  DOMESTIC_MODE_ICON,
  placeDataLevel,
  regionFor,
  skippedTransport,
} from '@travel-one/core';
import { useApp } from '../store';
import { liveTravelProviders, type DataSource } from '../liveProviders';
import { geocodeAddress } from '../geocodeAddress';
import Ionicons from '@expo/vector-icons/Ionicons';
import { priceText, won } from '../format';
import { isTransportItem, saveBooking, useBooking } from '../bookingState';
import { CheckedNotes, DataLevelNote, GiftList, OffSeasonBox, OffSeasonNote, SeasonCard } from '../ui/RegionInfo';
import { Banner, Button, Card, Chip, Field, H, Row, Screen, Sub, em, plain, s, useScreenScroll } from '../ui/kit';
import { TierBar, TierTag, TIER_START, sortWord, type SortLabels, type TierState } from '../ui/TierBar';
import { MapTag, PinMap, type Pin } from '../ui/PinMap';
import { ChoiceChip } from '../ui/StopsEditor';
import { PlaceDetail, type PlaceDetailTarget } from '../ui/PlaceDetail';
import { TransitSheet, type TransitRequest } from '../ui/TransitSheet';
import { EditStopSheet, type EditTarget } from '../ui/EditStop';
import { C } from '../ui/theme';
import { DateField } from '../ui/DateField';
import { PageTurn } from '../ui/PageTurn';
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

const FLIGHT_SORT: SortLabels = { rec: '추천순', price: '가격', time: '출발 시각', extra: '비행시간' };
const HOTEL_SORT: SortLabels = { rec: '추천순', price: '1박 요금', time: '중심까지 거리', extra: '평점' };
const COURSE_SORT: SortLabels = { rec: '추천순', price: '현지 경비', time: '이동 거리', extra: '장소 수' };

/** 지도에서 누른 코스 장소 (n은 같은 곳을 다시 눌러도 스크롤하게). */
interface StopFocus {
  course: string;
  day: number;
  index: number;
  n: number;
}

export function AutoPlanScreen() {
  const route = useRoute<RouteProp<RootStack, 'AutoPlan'>>();
  const fromTrip = !!route.params?.fromTrip;
  const { ledger: l, hasTrips, createTrip, refresh, showToast, auth, user } = useApp();
  /** 항공·호텔·장소가 실제 검색인지 예시인지 (화면 위에 표시). */
  const [sources, setSources] = useState<Partial<Record<'flights' | 'hotels' | 'places', DataSource>>>({});
  const providers = useMemo(() => liveTravelProviders(auth, !!user, (kind, src) => setSources((o) => (o[kind] === src ? o : { ...o, [kind]: src }))), [auth, user]);
  const { records, savePlanned, savePlaces, placesOf, prefs } = useMemories();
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
  // 책장 넘김 방향: 앞 단계로 돌아가면 반대로 넘긴다
  const ORDER: Step[] = ['input', 'flights', 'hotels', 'courses'];
  const turn = useRef<{ step: Step; back: boolean }>({ step: 'input', back: false });
  if (turn.current.step !== step) turn.current = { step, back: ORDER.indexOf(step) < ORDER.indexOf(turn.current.step) };
  const turnBack = turn.current.back;
  /** 국내(제주 빼고)면 항공편 대신 SRT·KTX·새마을·고속버스·자차·도보·이동 필요 없음 중에서 고른다. */
  const groundIn = country === 'KR' && city !== '' && isDomesticGround({ country, city });
  /** 이미 산 항공권·숙소가 있으면 그 단계를 건너뛴다. */
  const [haveFlight, setHaveFlight] = useState(false);
  /** 가격을 찾은 시각 (가격 옆 '검색 시점' 표시). */
  const [searchedAt, setSearchedAt] = useState<Date | null>(null);
  const [haveHotel, setHaveHotel] = useState(false);
  const [ownHotelName, setOwnHotelName] = useState('');
  /** 이미 예약한 숙소: 검색에서 고른 호텔 또는 주소로 찾은 위치 (없으면 시내 중심). */
  const [ownPick, setOwnPick] = useState<OwnPick | null>(null);
  const ownOpts = () => (ownPick ? { name: ownPick.name, lat: ownPick.lat, lng: ownPick.lng, area: ownPick.area } : { name: ownHotelName });
  /** 확정한 뒤 다시 짤 때: 예약했거나 이미 낸 교통편·숙소는 그대로 두고 그 단계를 건너뛴다. */
  const [booking] = useBooking(l.trip.tripId);
  const isBooked = (i: { id: string; isPaid: boolean; isUserLocked: boolean }) => i.isPaid || i.isUserLocked || !!booking?.done.includes(i.id);
  const bookedTransport = fromTrip ? l.timeline().filter((i) => isTransportItem(i) && isBooked(i)) : [];
  const bookedHotel = fromTrip ? l.timeline().find((i) => i.category === '숙박' && isBooked(i)) : undefined;
  const presetDone = useRef(false);
  useEffect(() => {
    if (!fromTrip || !booking || presetDone.current) return;
    presetDone.current = true;
    if (bookedTransport.length) setHaveFlight(true);
    if (bookedHotel) {
      const name = bookedHotel.title.replace(/\s*체크인.*$/, '');
      const known = placesOf(l.trip.tripId)?.hotel;
      setHaveHotel(true);
      setOwnHotelName(name);
      setOwnPick({ name, area: bookedHotel.place, ...(known ? { lat: known.lat, lng: known.lng } : {}) });
    }
  }, [booking, fromTrip]); // eslint-disable-line react-hooks/exhaustive-deps
  const [busy, setBusy] = useState(false);
  /** 지금 찾는 것 (대기 화면 안내). */
  const [busyWhat, setBusyWhat] = useState<'flights' | 'hotels' | 'courses'>('flights');
  const [error, setError] = useState<string | null>(null);
  const [req, setReq] = useState<PlanRequest | null>(null);
  const groundReq = !!req && isDomesticGround(req);
  const [flights, setFlights] = useState<FlightOffer[]>([]);
  const [flight, setFlight] = useState<FlightOffer | null>(null);
  const [hotels, setHotels] = useState<HotelOffer[]>([]);
  const [hotel, setHotel] = useState<HotelOffer | null>(null);
  const [courses, setCourses] = useState<Course[]>([]);
  const [openCourse, setOpenCourse] = useState<string | null>(null);
  /** 코스 고치기에 쓰는 이 도시 장소·정보. */
  const [cityPlaces, setCityPlaces] = useState<Place[]>([]);
  const [cityInfo, setCityInfo] = useState<CityInfo | null>(null);
  /** 목록 위 카테고리 칸(저가형·균형형·고급형)과 정렬. */
  const [flightView, setFlightView] = useState<TierState>(TIER_START);
  const [hotelView, setHotelView] = useState<TierState>(TIER_START);
  const [courseView, setCourseView] = useState<TierState>(TIER_START);
  const flightTiers = useMemo(() => classifyFlights(flights), [flights]);
  const hotelTiers = useMemo(() => classifyHotels(hotels), [hotels]);
  const courseTiers = useMemo(() => classifyCourses(courses), [courses]);
  const shownFlights = filterSort(flightTiers, flightView.tier, flightView.key, flightView.dir, flightSortValue);
  const shownHotels = filterSort(hotelTiers, hotelView.tier, hotelView.key, hotelView.dir, hotelSortValue);
  const shownCourses = filterSort(courseTiers, courseView.tier, courseView.key, courseView.dir, courseSortValue);
  /** 호텔 지도에서 고른 핀 (목록 번호 - 1). */
  const [hotelPin, setHotelPin] = useState<number | null>(null);
  const hotelRefs = useRef(new Map<string, View | null>());
  /** 코스 지도: 보는 날, 누른 장소. */
  const [mapDay, setMapDay] = useState(0);
  const [stopFocus, setStopFocus] = useState<StopFocus | null>(null);
  const [hotelJump, setHotelJump] = useState<{ id: string; n: number } | null>(null);
  /** 눌러서 강조만 한 항공편 (확정은 카드 오른쪽 위 '선택' 버튼). */
  const [flightMark, setFlightMark] = useState<string | null>(null);

  useEffect(() => {
    nav.setOptions({ title: { input: '여행 계획하기', flights: groundReq ? '1. 이동 수단 고르기' : '1. 항공편 고르기', hotels: '2. 호텔 고르기', courses: '3. 코스 고르기' }[step] });
  }, [nav, step, groundReq]);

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

  /** 다음 버튼을 막는 빠진 칸 (누르면 그 칸으로 가서 빨간 테두리로 알려 준다, Son 2026-12-17). */
  type Field = 'where' | 'when' | 'who';
  const problem: { field: Field; msg: string } | null = !country
    ? { field: 'where', msg: '어디로 갈지 나라를 골라 주세요' }
    : !city
      ? { field: 'where', msg: '도시를 골라 주세요' }
      : draftError
        ? { field: /날짜|돌아오는|출발|자동 추천은/.test(draftError) ? 'when' : /인원|예산/.test(draftError) ? 'who' : 'where', msg: draftError }
        : null;
  const [missing, setMissing] = useState<{ field: Field; msg: string; n: number } | null>(null);
  const fieldRefs = useRef<Partial<Record<Field, View | null>>>({});
  // 고치면 바로 빨간 표시를 내린다 (다른 칸이 비었으면 그 칸으로 바뀐다)
  useEffect(() => {
    setMissing((m) => (!m ? m : !problem ? null : m.field === problem.field && m.msg === problem.msg ? m : { ...problem, n: m.n }));
  }, [problem?.field, problem?.msg]); // eslint-disable-line react-hooks/exhaustive-deps
  const mark = (f: Field) => (missing?.field === f ? { borderWidth: 2.5, borderColor: C.spent, borderRadius: C.radius + 2 } : null);
  const missText = (f: Field) => (missing?.field === f ? <Text testID={`auto-missing-${f}`} style={{ color: C.spent, fontWeight: '800', marginBottom: 6 }}>{missing.msg}</Text> : null);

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
      setReq(draft);
      setBusyWhat(haveFlight ? (haveHotel ? 'courses' : 'hotels') : 'flights');
      const ground = isDomesticGround(draft);
      if (haveFlight) {
        // 항공권(국내면 교통편)이 이미 있으면 그 단계를 건너뛴다
        const info = await providers.places.cityInfo(draft);
        const f = ground ? ownGround(draft, bookedTransport) : ownFlight(draft, info, { departTime: bookedTransport[0]?.time, returnTime: bookedTransport.length > 1 ? bookedTransport[bookedTransport.length - 1].time : undefined });
        if (haveHotel) await toCourses(draft, f, ownHotel(draft, info, ownOpts()));
        else await toHotels(draft, f);
        return;
      }
      const list = ground ? domesticTransport(draft) : await searchFlights(draft, providers);
      setSearchedAt(new Date());
      setFlights(list);
      setFlightView(TIER_START);
      setStep('flights');
    });

  const toHotels = async (r: PlanRequest, f: FlightOffer) => {
    setFlight(f);
    if (haveHotel) {
      const info = await providers.places.cityInfo(r);
      await toCourses(r, f, ownHotel(r, info, ownOpts()));
      return;
    }
    setBusyWhat('hotels');
    setHotels(await searchHotels(r, f, providers));
    setSearchedAt(new Date());
    setHotelView(TIER_START);
    setHotelPin(null);
    setStep('hotels');
  };

  const toCourses = async (r: PlanRequest, f: FlightOffer, h: HotelOffer) => {
    setFlight(f);
    setHotel(h);
    setBusyWhat('courses');
    const [list, pl, info] = await Promise.all([suggestCourses(r, f, h, providers, records, planPrefs), providers.places.searchPlaces(r), providers.places.cityInfo(r)]);
    setCityPlaces(pl);
    setCityInfo(info);
    setCourses(list);
    setOpenCourse(list[0]?.id ?? null);
    setCourseView(TIER_START);
    setStopFocus(null);
    setMapDay(list[0]?.days.find((d) => d.stops.length)?.day ?? 0);
    setStep('courses');
  };

  const pickFlight = (f: FlightOffer) =>
    run(async () => {
      if (!req) return;
      await toHotels(req, f);
    });

  /** 항공권·교통편을 고르지 않고 다음으로 (Son 2026-12-27, 국내 여행). */
  const skipTransport = () => req && pickFlight(skippedTransport(req));

  const pickHotel = (h: HotelOffer) =>
    run(async () => {
      if (!req || !flight) return;
      await toCourses(req, flight, h);
    });

  const chooseCourse = (c: Course) => {
    if (!req || !flight || !hotel) return;
    setError(null);
    try {
      const items = courseItinerary(req, flight, hotel, c);
      const target = fromTrip ? l : createTrip({ stops: [{ country: req.country, city: req.city }], startDate: req.startDate, endDate: req.endDate, totalBudget: req.budget, budgetMode: req.travelers > 1 ? 'group' : 'personal', companions: Array.from({ length: req.travelers - 1 }, (_, i) => `동행 ${i + 1}`) });
      if (fromTrip) {
        // 확정한 일정이면 고치기 전 상태를 먼저 담아 둔다 (일정 탭에서 견주고 되돌릴 수 있게)
        if (booking?.confirmedAt && !booking.edit) void saveBooking(l.trip.tripId, { edit: { startedAt: new Date().toISOString(), snapshot: l.itinerarySnapshot(), places: placesOf(l.trip.tripId) } });
        // 날짜·도시를 바꿨으면 여행 정보도 맞춘다
        const changed = req.startDate !== l.trip.startDate || tripDayCount(req.startDate, req.endDate) !== l.trip.days || req.city !== first?.city || (l.trip.stops?.length ?? 0) !== 1;
        if (changed) {
          const d = tripDayCount(req.startDate, req.endDate);
          const currency = findDestination(req.country)?.currency;
          l.updateTrip({ startDate: req.startDate, days: d, stops: planStops([{ country: req.country, city: req.city }], d), ...(currency && currency !== l.trip.baseCurrency && !l.trip.localCurrencies.includes(currency) ? { localCurrencies: [...l.trip.localCurrencies, currency] } : {}) });
        }
      }
      // 이미 낸 일정·고정한 일정·예약한 일정은 두고 나머지를 코스로 바꾼다.
      // 예약한 교통편·숙소라도 '이미 있음'을 끄고 새로 골랐으면 새것으로 바꾼다
      const keep = (it: (typeof target.itinerary)[number]) => it.isPaid || it.isUserLocked || (fromTrip && !!booking?.done.includes(it.id) && (isTransportItem(it) ? haveFlight : it.category === '숙박' ? haveHotel : true));
      const kept = target.itinerary.filter(keep);
      for (const it of [...target.itinerary]) if (!keep(it)) target.removeItineraryItem(it.id);
      const dup = (it: (typeof items)[number]) => (isTransportItem(it) ? haveFlight && kept.some(isTransportItem) : it.category === '숙박' ? haveHotel && kept.some((k) => k.category === '숙박') : kept.some((k) => k.title === it.title));
      for (const it of items) if (!dup(it)) target.addItineraryItem(it);
      void saveBooking(target.trip.tripId, { transport: flight.skipped ? 'later' : undefined });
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

  /** 건너뛴 단계는 뒤로 갈 때도 건너뛴다. */
  const prevStep = (cur: Step): Step => {
    if (cur === 'courses') return haveHotel ? prevStep('hotels') : 'hotels';
    if (cur === 'hotels') return haveFlight ? 'input' : 'flights';
    return 'input';
  };
  const back = () => setStep(prevStep(step));

  // 화면 위 ← 버튼, 안드로이드 뒤로, 브라우저 뒤로: 코스 → 호텔 → 항공 → 입력 순으로 한 단계씩 돌아간다
  useEffect(
    () =>
      nav.addListener('beforeRemove', (e) => {
        const t = e.data.action.type;
        if (step === 'input' || (t !== 'GO_BACK' && t !== 'POP')) return;
        e.preventDefault();
        setError(null);
        setStep((cur) => prevStep(cur));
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
                {flight ? ` · ${em(flight.skipped ? '🕓' : flight.mode ? DOMESTIC_MODE_ICON[flight.mode] : '✈️')}${flight.airline}` : ''}
                {hotel && step === 'courses' ? ` · ${em('🏨')}${hotel.name}` : ''}
              </Sub>
            </View>
            <Button small kind="ghost" title="‹ 이전" onPress={back} testID="auto-back" />
          </Row>
          <StepDots step={step} ground={groundReq} skipped={!!flight?.skipped && step !== 'flights'} />
        </Card>
      ) : null}

      <PageTurn pageKey={step} back={turnBack}>
      {error ? <Banner text={error} /> : null}
      {busy ? <WaitCard what={busyWhat} skipFlight={haveFlight} skipHotel={haveHotel} ground={groundIn} /> : null}

      {step === 'input' ? (
        <>
          {fromTrip && (l.trip.stops?.length ?? 0) > 1 ? <Banner tone="review" text={`지금은 한 도시씩 추천해요. 코스를 고르면 이 여행은 고른 도시 하나로 바뀌어요 (지금: ${l.trip.stops!.map((x) => x.city).join(' → ')}).`} /> : null}
          {planPrefs ? <Banner tone="ok" text={`여행 돌아보기에서 고른 대로 짜요: ${describePlanPrefs(planPrefs).slice(0, 3).join(' · ')}`} /> : null}
          {prefs ? <Banner tone="review" text={`지난 여행 ${prefs.trips}번의 기록을 반영해 코스를 짜요 (하루 평균 ${prefs.stopsPerDay}곳${prefs.avoid.length ? `, 지난번에 뺀 곳 ${prefs.avoid.length}곳 제외` : ''}).`} /> : null}
          <ScrollJump target={missing ? fieldRefs.current[missing.field] : null} n={missing?.n ?? 0} />
          <CoachSpot id="form" style={{ gap: C.gap }}>
          <View ref={(r) => void (fieldRefs.current.where = r)} collapsable={false} style={mark('where')}>
          <Card>
            {missText('where')}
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
                {city ? <DataLevelNote country={country!} city={city} /> : null}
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
          </View>
          </CoachSpot>

          <View ref={(r) => void (fieldRefs.current.when = r)} collapsable={false} style={mark('when')}>
          <Card>
            {missText('when')}
            <H>언제 가요?</H>
            <Row style={{ gap: 10, alignItems: 'flex-start' }}>
              <View style={{ flex: 1 }}>
                <DateField label="출발일" value={start} onChange={(v) => (setStart(v), setEnd(addDays(v, Math.max(1, days || 4) - 1)))} min={todayIso()} testID="auto-start" />
              </View>
              <View style={{ flex: 1 }}>
                <DateField label="돌아오는 날" value={end} onChange={setEnd} min={isIsoDate(start) ? start : todayIso()} testID="auto-end" />
              </View>
            </Row>
            <TripLengthChips start={start} days={days} onNights={(n) => isIsoDate(start) && setEnd(addDays(start, n))} />
          </Card>
          </View>

          <View ref={(r) => void (fieldRefs.current.who = r)} collapsable={false} style={mark('who')}>
          <Card>
            {missText('who')}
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
          </View>

          <Card testID="auto-have">
            <H>이미 예약한 게 있나요?</H>
            <Sub>있으면 그 단계는 건너뛰고 바로 다음으로 가요. 낸 돈은 결제 내역(카드 알림·예약 메일)으로 들어와요.</Sub>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
              <ChoiceChip label={`${haveFlight ? '✓ ' : ''}${groundIn ? '교통편 이미 있음' : '항공권 이미 있음'}`} on={haveFlight} onPress={() => setHaveFlight((v) => !v)} testID="auto-have-flight" />
              <ChoiceChip label={haveHotel ? '✓ 숙소 이미 있음' : '숙소 이미 있음'} on={haveHotel} onPress={() => setHaveHotel((v) => !v)} testID="auto-have-hotel" />
            </View>
            {haveHotel ? <OwnHotelPicker draft={draft} providers={providers} text={ownHotelName} onText={setOwnHotelName} pick={ownPick} onPick={setOwnPick} /> : null}
          </Card>

          {problem ? <Sub style={{ color: C.spent }}>{problem.msg} · 버튼을 누르면 그 칸으로 가요</Sub> : null}
          <CoachSpot id="search">
            <View style={{ opacity: problem ? 0.55 : 1 }}>
            <Button title={haveFlight && haveHotel ? '🗺️ 코스 바로 짜 줘' : haveFlight ? '🏨 호텔부터 찾아 줘' : groundIn ? '🚄 이동 수단부터 골라 줘' : '✈️ 항공편부터 찾아 줘'} onPress={() => (problem ? setMissing((m) => ({ ...problem, n: (m?.n ?? 0) + 1 })) : findFlights())} disabled={busy} testID="auto-find" />
            </View>
          </CoachSpot>
          <Sub>항공편을 고르면 그 날짜로 호텔을 찾고, 호텔에서 출발하는 최적 경로 코스를 여러 개 만들어 드려요. {user ? '서버에 실제 검색이 켜져 있으면 실제 항공권·호텔·장소로, 아니면 예시 데이터로 찾아요.' : '로그인하면 실제 검색을 쓸 수 있어요. 지금은 예시 가격이에요 (테스트용).'}</Sub>
        </>
      ) : null}

      {step === 'flights' && req && groundReq ? (
        <>
          <Sub>서울에서 {req.city}까지 갈 방법을 골라 주세요. 시간·요금은 예시 값이에요 (가는 날 9시, 오는 날 {req.city === '울릉도' ? '10시' : '17시'} 출발 기준).</Sub>
          <SkipCard ground onSkip={skipTransport} disabled={busy} />
          {flights.map((f, fi) => (
            <Spot key={f.id} on={fi === 0}>
              <Card onPress={() => setFlightMark(f.id)} testID={`ground-${f.mode}`} style={flightMark === f.id ? markStyle() : undefined}>
                <Row style={{ alignItems: 'center', gap: 10 }}>
                  {C.icon === 'emoji' ? <Text style={{ fontSize: 28 }}>{f.mode ? DOMESTIC_MODE_ICON[f.mode] : '🚆'}</Text> : null}
                  <View style={{ flex: 1 }}>
                    <Row style={{ justifyContent: 'flex-start', gap: 6 }}>
                      <Text style={[s.body, { fontWeight: '800', fontSize: 17 }]}>{f.airline}</Text>
                      {f.tags.map((t) => (
                        <Chip key={t} label={t} tone={t === '최저가' ? 'review' : 'ok'} />
                      ))}
                    </Row>
                    <Sub>
                      {f.mode === 'none'
                        ? '이미 현지에 있거나 이동은 따로 해결해요'
                        : `편도 약 ${dur(f.outbound.durationMin)} · 가는 날 ${f.outbound.departAt.slice(11)} → ${f.outbound.arriveAt.slice(11)} 도착`}
                    </Sub>
                    {f.mode !== 'none' ? (
                      <Text style={[s.body, s.num, { marginTop: 4 }]}>
                        {f.totalPrice ? `왕복 ${f.mode === '자차' ? '' : `${req.travelers}명 `}${won(f.totalPrice)}` : '요금 없음'}
                        {f.cabin ? <Text style={s.sub}> · {f.cabin}</Text> : null}
                      </Text>
                    ) : null}
                  </View>
                  <SelectButton on={flightMark === f.id} onPress={() => pickFlight(f)} testID={`ground-select-${f.mode}`} />
                </Row>
              </Card>
            </Spot>
          ))}
        </>
      ) : null}

      {step === 'flights' && req && !groundReq ? (
        <>
          <SourceBadge source={sources.flights} live="실제 항공권 · Google 항공권 검색 결과 (가격은 예약 때 바뀔 수 있어요)" />
          {req.country === 'KR' ? <SkipCard onSkip={skipTransport} disabled={busy} /> : null}
          <Sub>왕복 항공편 {flights.length}개 · {sortWord(flightView, FLIGHT_SORT)} (가격과 현지에서 보낼 수 있는 시간을 함께 봤어요)</Sub>
          <CoachSpot id="tiers"><TierBar list={flightTiers} state={flightView} onChange={setFlightView} labels={FLIGHT_SORT} testID="flight-tiers" kind="flight" /></CoachSpot>
          {!shownFlights.length ? <Sub>이 칸에 맞는 항공편이 없어요.</Sub> : null}
          {shownFlights.map(({ item: f, ...t }, fi) => (
            <Spot key={f.id} on={fi === 0}>
            <Card onPress={() => setFlightMark(f.id)} testID={`flight-${f.id}`} style={flightMark === f.id ? markStyle() : undefined}>
              <Row style={{ alignItems: 'flex-start', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <TierTag t={t} />
                </View>
                <SelectButton on={flightMark === f.id} onPress={() => pickFlight(f)} testID={`flight-select-${f.id}`} />
              </Row>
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
              <PriceNote live={sources.flights === 'live'} at={searchedAt} what="항공" url={flightBookingUrl(f)} />
            </Card>
            </Spot>
          ))}
        </>
      ) : null}

      {step === 'hotels' && req && flight ? (
        <>
          {hotels.length ? (
            <CoachSpot id="map">
            <PinMap
              testID="hotel-map"
              pins={[
                ...shownHotels.map(({ item: h }, i): Pin => ({ lat: h.lat, lng: h.lng, label: String(i + 1), name: h.name })),
                ...(cityInfo0(req) ? [{ ...cityInfo0(req)!, label: '★', kind: 'center' as const, name: '시내 중심' }] : []),
              ]}
              selected={hotelPin}
              onPress={(i) => {
                setHotelPin(i);
                setHotelJump((j) => ({ id: shownHotels[i]?.item.id ?? '', n: (j?.n ?? 0) + 1 }));
              }}
              badge={
                <>
                  <MapTag text={`${em('🏨')}${req.city} 호텔 ${shownHotels.length}곳`} />
                  {sources.hotels === 'sample' ? <MapTag tone="review" text="예시 데이터 (실제 가격 아님)" /> : sources.hotels === 'live' ? <MapTag tone="ok" text="실제 호텔 검색" /> : sources.hotels === 'checked' ? <MapTag tone="ok" text="실제 숙소 · 위치 확인함" /> : null}
                </>
              }
            />
            </CoachSpot>
          ) : null}
          <ScrollJump target={hotelJump ? hotelRefs.current.get(hotelJump.id) : null} n={hotelJump?.n ?? 0} />
          <Sub>
            {md(hotels[0]?.checkIn ?? req.startDate)}~{md(hotels[0]?.checkOut ?? req.endDate)} · {hotels[0]?.nights ?? 0}박 · 객실 {Math.ceil(req.travelers / 2)}개 · {sortWord(hotelView, HOTEL_SORT)}. 지도 번호나 카드를 누르면 강조만 되고, 카드 오른쪽 위 '선택'을 눌러야 정해져요. 남은 예산 {won(req.budget - flight.totalPrice)}의 절반 안이면 &apos;예산 안&apos;.
          </Sub>
          {hotels.length === 0 ? <Banner text="이 항공편은 현지에서 묵는 밤이 없어요. 다른 항공편을 골라 주세요." /> : <CoachSpot id="tiers"><TierBar list={hotelTiers} state={hotelView} onChange={(v) => (setHotelView(v), setHotelPin(null))} labels={HOTEL_SORT} testID="hotel-tiers" kind="hotel" /></CoachSpot>}
          {hotels.length && !shownHotels.length ? <Sub>이 칸에 맞는 호텔이 없어요.</Sub> : null}
          {shownHotels.map(({ item: h, ...t }, hi) => (
            <Spot key={h.id} on={hi === 0}>
            <View ref={(r) => void hotelRefs.current.set(h.id, r)} collapsable={false}>
            <Card onPress={() => setHotelPin(hi)} testID={`hotel-${h.id}`} style={hotelPin === hi ? markStyle() : undefined}>
              <Row style={{ alignItems: 'flex-start', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <TierTag t={t} />
                </View>
                <SelectButton on={hotelPin === hi} onPress={() => pickHotel(h)} testID={`hotel-select-${h.id}`} />
              </Row>
              <Row style={{ alignItems: 'flex-start', gap: 10 }}>
                <View style={{ alignItems: 'center', gap: 4 }}>
                  <View style={{ width: 26, height: 26, borderRadius: 13, borderWidth: 2.5, borderColor: C.accent, backgroundColor: hotelPin === hi ? C.accent : C.card, alignItems: 'center', justifyContent: 'center' }} testID={`hotel-num-${hi + 1}`}>
                    <Text style={{ fontWeight: '900', fontSize: 12, color: hotelPin === hi ? C.onAccent : C.accent }}>{hi + 1}</Text>
                  </View>
                  {C.icon === 'emoji' ? <Text style={{ fontSize: 24 }}>{h.emoji}</Text> : null}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[s.body, { fontWeight: '800' }]}>{h.name}</Text>
                  <Sub>
                    {[h.stars ? '★'.repeat(h.stars) : '', h.rating ? `평점 ${h.rating.toFixed(1)} (${h.reviewCount.toLocaleString('ko-KR')})` : h.area, h.priceBasis && h.distanceKm > 10 ? '' : `중심까지 ${h.distanceKm}km`].filter(Boolean).join(' · ')}
                  </Sub>
                  {h.areaNote ? <Sub>{h.area}: {h.areaNote}</Sub> : null}
                  {h.amenities.length || h.freeCancel ? (
                    <Sub>
                      {h.amenities.join(' · ')}
                      {h.freeCancel ? ' · 무료 취소' : ''}
                    </Sub>
                  ) : null}
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 2 }}>
                    {h.tags.map((t) => (
                      <Chip key={t} label={t} tone={t === '추천' ? 'ok' : 'asset'} />
                    ))}
                    <Chip label={h.fitsBudget ? '예산 안' : '예산 초과'} tone={h.fitsBudget ? 'ok' : 'warn'} />
                  </View>
                </View>
              </Row>
              <Row style={{ marginTop: 6 }}>
                <Sub style={{ flex: 1 }}>{h.priceEstimated ? `가격 확인 전 · 예산에는 1박 ${won(h.nightlyRate)}으로 넣어요` : `1박 ${won(h.nightlyRate)} × ${h.nights}박 × ${h.rooms}실`}</Sub>
                <Text style={[s.body, s.num, { flexShrink: 0 }]}>{won(h.totalPrice)}</Text>
              </Row>
              <PriceNote live={sources.hotels === 'live'} at={searchedAt} basis={h.priceBasis} estimated={h.priceEstimated} what="호텔" url={hotelBookingUrl(h, req.city)} />
            </Card>
            </View>
            </Spot>
          ))}
        </>
      ) : null}

      {step === 'courses' && req && flight && hotel ? (
        <>
          <SeasonCard req={req} />
          <CoachSpot id="map">
          <CourseMap
            course={shownCourses.find((x) => x.item.id === openCourse)?.item ?? shownCourses[0]?.item ?? courses[0]}
            hotel={hotel}
            day={mapDay}
            onDay={setMapDay}
            focus={stopFocus}
            source={sources.places}
            onStop={(course, day, index) => {
              setOpenCourse(course);
              setStopFocus((f) => ({ course, day, index, n: (f?.n ?? 0) + 1 }));
            }}
          />
          </CoachSpot>
          <Sub>{hotel.name}에서 출발해 가까운 곳끼리 묶고 이동이 가장 짧은 순서로 짰어요 · {sortWord(courseView, COURSE_SORT)}. 지도 번호를 누르면 그 일정으로 가요.</Sub>
          <CoachSpot id="tiers"><TierBar list={courseTiers} state={courseView} onChange={setCourseView} labels={COURSE_SORT} testID="course-tiers" kind="course" /></CoachSpot>
          {!shownCourses.length ? <Sub>이 칸에 맞는 코스가 없어요.</Sub> : null}
          {shownCourses.map(({ item: c, ...t }, ci) => (
            <Spot key={c.id} on={ci === 0}>
            <CourseCard tier={t} focus={stopFocus?.course === c.id ? stopFocus : null} first={ci === 0} c={c} req={req} flight={flight} hotel={hotel} open={openCourse === c.id} onToggle={() => setOpenCourse(openCourse === c.id ? null : c.id)} onChoose={() => chooseCourse(c)} fromTrip={fromTrip} places={cityPlaces} onEdit={(day, i, e) => cityInfo && setCourses((cs) => cs.map((x) => (x.id === c.id ? editCourseStop(x, day, i, e, { hotel, info: cityInfo, travelers: req.travelers }) : x)))} />
            </Spot>
          ))}
        </>
      ) : null}
      </PageTurn>
      <TopOnStep step={step} />
    </Screen>
  );
}

/**
 * 몇 박 며칠: 1~4박 칩 + '더 보기'(n박을 직접). 달력으로 날짜를 고르면 맞는 칩이 켜지고,
 * 목록에 없는 기간이면 '더 보기' 칩이 'n박 n+1일'로 바뀌어 켜진다.
 */
function TripLengthChips({ start, days, onNights }: { start: string; days: number; onNights: (n: number) => void }) {
  const nights = days - 1;
  const quick = [1, 2, 3, 4];
  const custom = days > 0 && !quick.includes(nights);
  const [more, setMore] = useState(false);
  const step = (d: number) => onNights(Math.max(1, Math.min(13, (nights >= 1 ? nights : 4) + d)));
  return (
    <>
      {days > 0 ? (
        <Text style={[s.body, { fontWeight: '800', marginBottom: 6, color: C.accentInk }]} testID="auto-length">
          {em('📅')}{nights === 0 ? '당일치기' : `${nights}박 ${days}일`} · {md(start)} 출발
        </Text>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {quick.map((n) => (
          <ChoiceChip key={n} label={`${n}박 ${n + 1}일`} on={days === n + 1} onPress={() => (onNights(n), setMore(false))} testID={`auto-nights-${n}`} />
        ))}
        <ChoiceChip label={custom ? `${nights === 0 ? '당일' : `${nights}박 ${days}일`} ▾` : more ? '더 보기 ▴' : '더 보기 ▾'} on={custom} onPress={() => setMore((v) => !v)} testID="auto-nights-more" />
      </View>
      {more ? (
        <Row style={{ marginTop: 10, padding: 10, borderRadius: C.radiusSm, borderWidth: 1.5, borderColor: C.line, backgroundColor: C.card }} >
          <Text style={[s.body, { fontWeight: '700' }]}>직접 정하기</Text>
          <Row style={{ gap: 10 }}>
            <Button small kind="secondary" title="−" onPress={() => step(-1)} testID="auto-nights-minus" />
            <Text style={[s.body, s.num, { minWidth: 84, textAlign: 'center' }]}>{nights <= 0 ? '당일' : `${nights}박 ${days}일`}</Text>
            <Button small kind="secondary" title="+" onPress={() => step(1)} testID="auto-nights-plus" />
          </Row>
        </Row>
      ) : null}
    </>
  );
}

/** 눌러서 강조한 카드 테두리. */
const markStyle = () => ({ borderWidth: 2.5, borderColor: C.accent });

/** 카드 오른쪽 위 '선택' 버튼: 이걸 눌러야 확정된다 (카드·지도 번호는 강조만). */
function SelectButton({ on, onPress, testID }: { on: boolean; onPress: () => void; testID?: string }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" accessibilityLabel="이걸로 선택" testID={testID} style={({ pressed }) => ({ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999, borderWidth: 2, borderColor: C.accent, backgroundColor: on ? C.accent : C.card, opacity: pressed ? 0.75 : 1 })}>
      <Text style={{ fontWeight: '900', fontSize: 14, color: on ? C.onAccent : C.accentInk }}>선택</Text>
    </Pressable>
  );
}

/** 사용법이 가리킬 첫 항목만 감싼다. */
function Spot({ on, id = 'list', children }: { on: boolean; id?: string; children: React.ReactNode }) {
  return on ? <CoachSpot id={id}>{children}</CoachSpot> : <>{children}</>;
}

function StepDots({ step, ground, skipped }: { step: Step; ground?: boolean; skipped?: boolean }) {
  const steps: Array<[Step, string]> = [
    ['flights', `${ground ? '이동' : '항공'}${skipped ? ' 건너뜀' : ''}`],
    ['hotels', '호텔'],
    ['courses', '코스'],
  ];
  const at = steps.findIndex(([k]) => k === step);
  return (
    <Row style={{ gap: 6, marginTop: 8, justifyContent: 'flex-start' }}>
      {steps.map(([k, label], i) => (
        <Chip key={k} label={`${i < at ? (i === 0 && skipped ? '↷' : '✓') : i + 1} ${label}`} tone={i === at ? 'review' : i < at ? 'ok' : 'default'} />
      ))}
    </Row>
  );
}

/** 항공권·교통편을 고르지 않고 다음으로 가는 칸 (국내 여행). */
function SkipCard({ ground, onSkip, disabled }: { ground?: boolean; onSkip: () => void; disabled?: boolean }) {
  return (
    <Card testID="transport-skip-card">
      <Text style={[s.body, { fontWeight: '800', fontSize: 16 }]}>이미 샀거나 아직 못 정했나요?</Text>
      <Sub>낮 12시쯤 도착해 마지막 날 저녁 6시쯤 돌아오는 걸로 짜 드려요. 일정 탭에서 언제든 넣을 수 있어요.</Sub>
      <View style={{ marginTop: 10 }}>
        <Button title={ground ? '교통편 없이 넘어가기' : '항공권 없이 넘어가기'} onPress={onSkip} disabled={disabled} testID="transport-skip" />
      </View>
    </Card>
  );
}

/** 이미 예약한 국내 교통편: 예약한 수단과 시각을 그대로 쓴다 (없으면 이동 필요 없음처럼). */
function ownGround(req: PlanRequest, booked: Array<{ transport?: string; time?: string }>): FlightOffer {
  const list = domesticTransport(req);
  const base = list.find((x) => x.mode !== 'none' && x.mode === booked[0]?.transport) ?? list.find((x) => x.mode === 'none')!;
  const at = (leg: FlightOffer['outbound'], time?: string): FlightOffer['outbound'] => {
    if (!time || !/^\d{2}:\d{2}$/.test(time)) return leg;
    const departAt = `${leg.departAt.slice(0, 10)}T${time}`;
    return { ...leg, departAt, arriveAt: new Date(Date.parse(`${departAt}:00Z`) + leg.durationMin * 60000).toISOString().slice(0, 16) };
  };
  return { ...base, id: 'own-ground', airline: '이미 예약한 교통편', outbound: at(base.outbound, booked[0]?.time), inbound: at(base.inbound, booked.length > 1 ? booked[booked.length - 1].time : undefined), pricePerPerson: 0, totalPrice: 0, budgetShare: 0, tags: ['이미 예약함'] };
}

function Leg({ label, leg }: { label: string; leg: FlightOffer['outbound'] }) {
  const nextDay = leg.arriveAt.slice(0, 10) !== leg.departAt.slice(0, 10) ? ' (+1)' : '';
  return (
    <Row style={{ marginTop: 6, justifyContent: 'flex-start', gap: 8 }}>
      <Sub style={{ width: 56 }}>{label}</Sub>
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

function CourseCard({ c, req, flight, hotel, open, onToggle, onChoose, fromTrip, first, places, onEdit, tier, focus }: { tier: Parameters<typeof TierTag>[0]['t']; focus: StopFocus | null; places: Place[]; onEdit: (day: number, index: number, e: StopEdit) => void; first?: boolean; c: Course; req: PlanRequest; flight: FlightOffer; hotel: HotelOffer; open: boolean; onToggle: () => void; onChoose: () => void; fromTrip: boolean }) {
  const b = planBudget(req, flight, hotel, c);
  const unknownCost = c.days.flatMap((d) => d.stops).filter((x) => x.costUnknown && !x.meal).length;
  const [tab, setTab] = useState<'days' | 'food' | 'gift' | 'info'>('days');
  const region = regionFor(req.country, req.city);
  const slotRefs = useRef(new Map<string, View | null>());
  const scroller = useScreenScroll();
  // 지도에서 장소를 누르면: 날짜별 코스를 펴고 그 일정으로 스크롤
  useEffect(() => {
    if (!focus) return;
    setTab('days');
    const t = setTimeout(() => scroller?.scrollIntoView(slotRefs.current.get(`${focus.day}-${focus.index}`), 80), 120);
    return () => clearTimeout(t);
  }, [focus?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  const [detail, setDetail] = useState<PlaceDetailTarget | null>(null);
  const [openTip, setOpenTip] = useState<string | null>(null);
  const [edit, setEdit] = useState<EditTarget | null>(null);
  /** 편집 중인 날 (날짜 줄 오른쪽 ✏️ 편집을 누르면 카드마다 ▲▼·고치기·지우기가 나온다, Son 2026-12-17). */
  const [editDay, setEditDay] = useState<number | null>(null);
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
    <Card testID={`course-${c.theme}`} style={open ? markStyle() : undefined}>
      <PlaceDetail target={detail} onClose={() => setDetail(null)} />
      <TransitSheet req={transit} onClose={() => setTransit(null)} />
      <EditStopSheet target={edit} onClose={() => setEdit(null)} onApply={(e) => edit && onEdit(edit.day, edit.index, e)} />
      <Pressable onPress={onToggle} accessibilityRole="button">
        <TierTag t={tier} />
        <Row>
          <Text style={[s.body, { fontWeight: '800', fontSize: 17, flex: 1 }]}>
            {plain(`${c.emoji} ${c.title}`)}
          </Text>
          <SelectButton on={open} onPress={onChoose} testID={`course-select-${c.theme}`} />
        </Row>
        <Row style={{ justifyContent: 'flex-start' }}>
          <Chip label={b.fits ? `예산 안 · ${won(b.remaining)} 남음` : `${won(-b.remaining)} 초과`} tone={b.fits ? 'ok' : 'warn'} />
        </Row>
        {c.recommended ? <Text style={[s.sub, { color: C.free, fontWeight: '700', marginTop: 2 }]}>⭐ {c.recommended}</Text> : null}
        <Sub>{c.summary}</Sub>
        {placeDataLevel(req.country, req.city) === 'checked' ? null : <DataLevelNote country={req.country} city={req.city} short />}
        <Sub style={{ marginTop: 4 }}>{em('📍')}{c.highlights.join(', ')}</Sub>
        <Row style={{ marginTop: 8, gap: 8 }}>
          <Sub style={{ flex: 1 }}>
            {isDomesticGround(req) ? '교통' : '항공'} {won(b.flight)} + 숙박 {won(b.hotel)} + 현지 {won(b.activities)}
          </Sub>
          <Text style={[s.body, s.num]}>{won(b.total)}</Text>
        </Row>
        <Sub>
          이동 {c.totalDistanceKm}km · 맛집 {c.restaurants.length}곳 · 현지 경비 1인 {won(c.perPersonCost)} {open ? '▲' : '▼ 자세히'}
        </Sub>
        {unknownCost ? <Sub>요금을 확인하지 못한 곳 {unknownCost}곳의 입장료는 빠져 있어요. 예산에 여유를 두세요.</Sub> : null}
      </Pressable>

      {open ? (
        <View style={{ marginTop: 10 }}>
          <Row style={{ gap: 6, justifyContent: 'flex-start', flexWrap: 'wrap' }}>
            <ChoiceChip label="날짜별 코스" on={tab === 'days'} onPress={() => setTab('days')} />
            <ChoiceChip label={`맛집 ${c.restaurants.length}`} on={tab === 'food'} onPress={() => setTab('food')} testID={`course-food-${c.theme}`} />
            {region?.gifts.length ? <ChoiceChip label={`선물 ${region.gifts.length}`} on={tab === 'gift'} onPress={() => setTab('gift')} testID={`course-gift-${c.theme}`} /> : null}
            <ChoiceChip label="여행 정보" on={tab === 'info'} onPress={() => setTab('info')} testID={`course-info-${c.theme}`} />
          </Row>

          {tab === 'days' && c.why?.length ? (
            <View style={{ marginTop: 12, padding: 12, borderRadius: C.radiusSm, backgroundColor: C.tint }} testID={`course-why-${c.theme}`}>
              <Text style={[s.body, { fontWeight: '800' }]}>왜 이렇게 짰나요?</Text>
              {c.why.map((w) => (
                <Sub key={w} style={{ marginTop: 4, color: C.ink }}>
                  • {w}
                </Sub>
              ))}
            </View>
          ) : null}
          {tab === 'days' && c.offSeason?.length ? <OffSeasonBox picks={c.offSeason} theme={c.theme} onOpen={showPlace} /> : null}
          {tab === 'gift' && region ? <GiftList region={region} /> : null}
          {tab === 'days'
            ? c.days.map((d) => (
                <View key={d.day} style={{ marginTop: 12 }}>
                  <Row style={{ alignItems: 'center', gap: 8 }}>
                    <Text style={[s.body, { fontWeight: '800', flex: 1 }]}>
                      {d.day + 1}일차 {md(d.date)} · {d.title}
                    </Text>
                    {d.stops.length ? (
                      <Spot on={!!first && d === c.days.find((x) => x.stops.length)} id="edit">
                        <Pressable
                          onPress={() => setEditDay(editDay === d.day ? null : d.day)}
                          hitSlop={6}
                          accessibilityRole="button"
                          accessibilityLabel={editDay === d.day ? '편집 끝내기' : `${d.day + 1}일차 일정 편집`}
                          testID={`edit-day-${c.theme}-${d.day}`}
                          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, borderWidth: 1.5, borderColor: C.accent, backgroundColor: editDay === d.day ? C.accent : pressed ? C.tint : C.card })}
                        >
                          <Ionicons name={editDay === d.day ? 'checkmark' : 'create-outline'} size={15} color={editDay === d.day ? C.onAccent : C.accentInk} />
                          <Text style={{ fontWeight: '800', fontSize: 13, color: editDay === d.day ? C.onAccent : C.accentInk }}>{editDay === d.day ? '완료' : '편집'}</Text>
                        </Pressable>
                      </Spot>
                    ) : null}
                  </Row>
                  {d.note ? <Sub>{d.note}</Sub> : null}
                  {d.stops.length === 0 ? <Sub>호텔에서 쉬거나 자유롭게 보내요.</Sub> : null}
                  {d.stops.map((st, i) => {
                    const prevEnd = i > 0 ? d.stops[i - 1].end : null;
                    const gap = prevEnd && st.travel ? toMin(st.start) - st.travel.minutes - toMin(prevEnd) : 0;
                    return (
                      <View key={`${st.placeId}-${i}`}>
                        {gap >= 90 ? <Sub style={{ marginLeft: 52, fontStyle: 'italic' }}>{em('☕')}자유 시간 {dur(gap)}</Sub> : null}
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
                              {i === 0 ? `${em('🏨')}호텔에서 ` : ''}{em(MODE_ICON[st.travel.mode])}{st.travel.mode} {st.travel.minutes}분{st.travel.km ? ` · ${st.travel.km}km` : ''}
                              {st.travel.cost ? ` · ${won(st.travel.cost)}` : ''}
                            </Text>
                            <Text style={[s.sub, { color: C.accent, fontWeight: '700' }]}>{st.travel.mode === '대중교통' ? '타는 곳·요금 ›' : '길·대안 ›'}</Text>
                          </Pressable>
                        ) : null}
                        {/* 시간대마다 한 칸씩 카드로 */}
                        <View ref={(r) => void slotRefs.current.set(`${d.day}-${i}`, r)} collapsable={false} style={{ flexDirection: 'row', gap: 10, marginTop: 6, padding: 10, borderRadius: 12, borderWidth: focus?.day === d.day && focus.index === i ? 2 : 1, borderColor: focus?.day === d.day && focus.index === i ? C.accent : C.line, backgroundColor: C.soft2 }} testID={`slot-${c.theme}-${d.day}-${i}`}>
                          <View style={{ width: 52, alignItems: 'center', justifyContent: 'center' }}>
                            <Text style={[s.body, s.num, { fontWeight: '800', color: C.ink }]}>{st.start}</Text>
                          </View>
                          <Pressable onPress={() => showStop(d, i)} accessibilityRole="button" testID={`stop-${c.theme}-${d.day}-${i}`} style={({ pressed }) => [{ flex: 1, flexDirection: 'row', alignItems: 'flex-start', gap: 6, borderRadius: 8 }, pressed && { opacity: 0.7 }]}>
                            <View style={{ flex: 1 }}>
                              <Text style={[s.body, { fontWeight: '700' }]}>
                                {C.icon === 'emoji' ? `${st.emoji} ` : ''}
                                {st.meal ? `${MEAL[st.meal]} · ` : ''}
                                {st.name}
                              </Text>
                              <Sub>
                                {[st.area, st.note, st.rating ? `★ ${st.rating}` : '', st.hours ? st.hours : '', `~${st.end}`, st.placeId?.startsWith('generic-') ? `예상 ${won(st.cost)}` : priceText(st.cost, st.costUnknown)].filter(Boolean).join(' · ')}
                              </Sub>
                              {st.tip ? <Sub style={{ color: C.accent }}>{em('💡')}{st.tip}</Sub> : null}
                              {st.offSeason ? <OffSeasonNote text={st.offSeason} /> : null}
                            </View>
                            {editDay === d.day ? null : <Text style={[s.sub, { alignSelf: 'center' }]}>›</Text>}
                          </Pressable>
                          {editDay === d.day ? (
                            <View style={{ flexDirection: 'row', flexWrap: 'wrap', width: 76, gap: 4, alignSelf: 'center', justifyContent: 'flex-end' }}>
                              <EditIcon icon="chevron-up" label="위로" disabled={i === 0} onPress={() => onEdit(d.day, i, { type: 'move', dir: -1 })} testID={`edit-up-${c.theme}-${d.day}-${i}`} />
                              <EditIcon icon="chevron-down" label="아래로" disabled={i === d.stops.length - 1} onPress={() => onEdit(d.day, i, { type: 'move', dir: 1 })} testID={`edit-down-${c.theme}-${d.day}-${i}`} />
                              <EditIcon icon="create-outline" label="고치기" onPress={() => setEdit({ stop: st, day: d.day, index: i, label: `${d.day + 1}일차 ${i + 1}번째`, alternatives: stopAlternatives(c, d.day, i, places) })} testID={`edit-${c.theme}-${d.day}-${i}`} />
                              <EditIcon icon="trash-outline" label="지우기" danger onPress={() => onEdit(d.day, i, { type: 'delete' })} testID={`edit-del-${c.theme}-${d.day}-${i}`} />
                            </View>
                          ) : null}
                        </View>
                      </View>
                    );
                  })}
                  {d.backToHotel ? (
                    <Sub style={{ marginLeft: 52 }}>
                      {em('🏨')}호텔로 {em(MODE_ICON[d.backToHotel.mode])}{d.backToHotel.minutes}분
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
                  {C.icon === 'emoji' ? <Text style={{ fontSize: 24 }}>{r.emoji}</Text> : null}
                  <View style={{ flex: 1 }}>
                    <Text style={[s.body, { fontWeight: '700' }]}>{r.name}</Text>
                    <Sub>{[r.note, r.area, r.rating ? `★ ${r.rating}` : '', r.hours ? r.hours : ''].filter(Boolean).join(' · ')}</Sub>
                    {r.tip ? <Sub style={{ color: C.accent }}>{em('💡')}{r.tip}</Sub> : null}
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={[s.sub, s.num, { color: C.ink }]}>{priceText(r.cost, r.costUnknown)}</Text>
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
              {region ? <CheckedNotes region={region} /> : null}
            </View>
          ) : null}

          <View style={{ marginTop: 12 }}>
            <Spot on={!!first} id="choose">
              <Button title={fromTrip ? '이 코스로 일정 바꾸기' : '이 코스로 여행 만들기'} onPress={onChoose} testID={`course-choose-${c.theme}`} />
            </Spot>
          </View>
          <Sub style={{ marginTop: 6 }}>{fromTrip ? '이미 낸 일정, 고정한 일정, 예약한 일정은 그대로 두고 나머지를 이 코스로 바꿔요.' : '항공·호텔·코스가 날짜·시간 순 일정으로 들어가요. 예약은 각 사이트에서 해 주세요.'}</Sub>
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
/** 찾는 동안: 어느 단계인지, 몇 초째인지, 왜 걸리는지. */
function WaitCard({ what, skipFlight, skipHotel, ground }: { what: 'flights' | 'hotels' | 'courses'; skipFlight: boolean; skipHotel: boolean; ground?: boolean }) {
  const [sec, setSec] = useState(0);
  useEffect(() => {
    setSec(0);
    const h = setInterval(() => setSec((x) => x + 1), 1000);
    return () => clearInterval(h);
  }, [what]);
  const steps: Array<['flights' | 'hotels' | 'courses', string, boolean]> = [
    ['flights', ground ? '이동 수단 찾기' : '항공편 찾기', skipFlight],
    ['hotels', '그 날짜 호텔 찾기', skipHotel],
    ['courses', '호텔에서 출발하는 코스 짜기', false],
  ];
  const at = steps.findIndex(([k]) => k === what);
  return (
    <Card testID="auto-wait" style={{ marginVertical: 8 }}>
      <Row>
        <Text style={[s.body, { fontWeight: '800' }]}>{steps[at]?.[1]} 중… {sec}초</Text>
        <ActivityIndicator />
      </Row>
      <View style={{ marginTop: 8, gap: 4 }}>
        {steps.map(([k, label, skipped], i) => (
          <Sub key={k} style={i === at ? { color: C.accentInk, fontWeight: '800' } : undefined}>
            {skipped ? '↷' : i < at ? '✓' : i === at ? '●' : '○'} {label}
            {skipped ? ' (이미 예약함)' : ''}
          </Sub>
        ))}
      </View>
      {sec >= 4 ? <Sub style={{ marginTop: 6 }}>실제 가격을 찾을 때는 10~20초쯤 걸릴 수 있어요. 같은 조건으로 다시 찾으면 10분 동안은 바로 나와요.</Sub> : null}
    </Card>
  );
}

/** 가격 옆 안내: 언제 찾은 가격인지, 세금 포함 여부, 예약 사이트로 가는 링크. */
function PriceNote({ live, at, what, url, basis, estimated }: { live: boolean; at: Date | null; what: '항공' | '호텔'; url: string; basis?: string; estimated?: boolean }) {
  const hhmm = at ? `${at.getMonth() + 1}/${at.getDate()} ${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}` : '';
  const text = live
    ? `${hhmm} 검색 가격 · ${what === '항공' ? '세금 포함, 수하물·좌석 선택은 별도일 수 있어요' : '세금 포함 추정, 사이트마다 수수료가 다를 수 있어요'}`
    : estimated
      ? '실제 숙소지만 가격은 아직 확인하지 못했어요. 위 금액은 예산 계산용이니 예약 사이트에서 꼭 확인해 주세요'
    : basis
      ? `확인할 때 가격이에요 (${basis}). 고른 날짜의 가격은 예약 사이트에서 확인해 주세요`
      : '예시 가격이에요 (테스트 버전). 실제 가격은 예약 사이트에서 확인해 주세요';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 }}>
      <Text style={[s.sub, { flex: 1, fontSize: 12 }]}>{text}</Text>
      <Pressable onPress={() => Linking.openURL(url).catch(() => {})} accessibilityRole="link" hitSlop={8} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12, borderWidth: 1, borderColor: C.line, minHeight: 32, justifyContent: 'center' }} testID={`book-${what}`}>
        <Text style={[s.sub, { fontWeight: '800', color: C.accentInk }]}>예약 사이트 ↗</Text>
      </Pressable>
    </View>
  );
}

function SourceBadge({ source, live }: { source?: DataSource; live: string }) {
  if (!source) return null;
  return source === 'live' ? <Banner tone="ok" text={live} /> : <Banner tone="review" text="테스트 버전이라 예시 가격·장소를 보여 드려요. 정식 버전에서는 실제 항공권·호텔 가격으로 바뀌어요. 각 카드의 '예약 사이트 ↗'에서 실제 가격을 볼 수 있어요." />;
}

/** 호텔 지도의 시내 중심 (예시 데이터에 있는 도시만). */
function cityInfo0(req: PlanRequest): { lat: number; lng: number } | null {
  const info = cityInfoFor(req.country, req.city);
  return info.airport === 'XXX' ? null : info.center;
}

/**
 * 코스 지도: 고른(펼친) 코스의 하루 경로. 호텔(H) → 1 → 2 … → 호텔. 장소를 누르면 그 일정으로 스크롤.
 * 코스를 고치면 courses가 바뀌니 경로도 바로 다시 그린다.
 */
function CourseMap({ course, hotel, day, onDay, focus, onStop, source }: { course?: Course; hotel: HotelOffer; day: number; onDay: (d: number) => void; focus: StopFocus | null; onStop: (course: string, day: number, index: number) => void; source?: DataSource }) {
  if (!course) return null;
  const withStops = course.days.filter((d) => d.stops.length);
  const d = withStops.find((x) => x.day === day) ?? withStops[0];
  const pins: Pin[] = [{ lat: hotel.lat, lng: hotel.lng, label: 'H', kind: 'hotel', name: hotel.name }, ...(d?.stops ?? []).map((st, i): Pin => ({ lat: st.lat, lng: st.lng, label: String(i + 1), name: st.name }))];
  const sel = focus && d && focus.course === course.id && focus.day === d.day ? focus.index + 1 : null;
  const minutes = d ? d.stops.reduce((a, st) => a + (st.travel?.minutes ?? 0), 0) + (d.backToHotel?.minutes ?? 0) : 0;
  return (
    <View testID="course-map">
      <PinMap
        testID="course-map"
        pins={pins}
        line={d?.backToHotel ? 'loop' : true}
        selected={sel}
        onPress={(i) => d && i > 0 && onStop(course.id, d.day, i - 1)}
        badge={
          <>
            <MapTag text={plain(`${course.emoji} ${course.title}`)} />
            {d ? <MapTag text={`${d.day + 1}일차 · ${d.stops.length}곳 · ${d.distanceKm}km · 이동 ${minutes}분`} /> : null}
            {source === 'sample' ? <MapTag tone="review" text="예시 데이터" /> : source === 'checked' ? <MapTag tone="ok" text="실제 장소 · 위치 확인함" /> : null}
          </>
        }
      />
      {withStops.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingBottom: 8 }}>
          {withStops.map((x) => (
            <ChoiceChip key={x.day} label={`${x.day + 1}일차 ${x.title}`} on={x.day === d?.day} onPress={() => onDay(x.day)} testID={`course-map-day-${x.day}`} />
          ))}
        </ScrollView>
      ) : null}
      {!withStops.length ? <Sub>이 코스는 다닐 곳이 없어요.</Sub> : null}
    </View>
  );
}

/** 화면 안에서 n이 바뀔 때마다 target으로 스크롤 (화면 스크롤은 Screen 안쪽에서만 다룰 수 있다). */
function ScrollJump({ target, n }: { target?: View | null; n: number }) {
  const scroller = useScreenScroll();
  useEffect(() => {
    if (!n || !target) return;
    const t = setTimeout(() => scroller?.scrollIntoView(target, 80), 60);
    return () => clearTimeout(t);
  }, [n]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

/** 단계가 바뀌면 화면 맨 위로 (이전 단계에서 내려 둔 자리에 머물지 않게). */
function TopOnStep({ step }: { step: Step }) {
  const scroller = useScreenScroll();
  useEffect(() => {
    scroller?.toTop();
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

interface OwnPick {
  name: string;
  lat?: number;
  lng?: number;
  area?: string;
  note?: string;
}

/**
 * 이미 예약한 숙소 고르기 (Son 2026-12-17): 이름으로 호텔 검색 → 고르면 그 위치에서 코스를 짠다.
 * 검색에 없으면 주소를 넣어 그 주소를 기점으로. 주소를 못 찾으면 시내 중심 기준.
 */
function OwnHotelPicker({ draft, providers, text, onText, pick, onPick }: { draft: PlanRequest | null; providers: ReturnType<typeof liveTravelProviders>; text: string; onText: (v: string) => void; pick: OwnPick | null; onPick: (p: OwnPick | null) => void }) {
  const [list, setList] = useState<HotelOffer[]>([]);
  const [loading, setLoading] = useState(false);
  const [addr, setAddr] = useState('');
  const [finding, setFinding] = useState(false);
  const key = draft ? `${draft.country}|${draft.city}|${draft.startDate}|${draft.endDate}` : '';
  useEffect(() => {
    if (!draft) return setList([]);
    let alive = true;
    setLoading(true);
    providers.hotels
      .searchHotels({ country: draft.country, city: draft.city, checkIn: draft.startDate, checkOut: draft.endDate, travelers: draft.travelers, rooms: Math.ceil(draft.travelers / 2) })
      .then((r) => alive && setList(r))
      .catch(() => alive && setList([]))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const q = text.trim().toLowerCase();
  const hits = q ? list.filter((h) => h.name.toLowerCase().includes(q) || h.area.toLowerCase().includes(q)).slice(0, 5) : [];
  if (pick)
    return (
      <View testID="own-hotel-picked" style={{ marginTop: 10, padding: 12, borderRadius: C.radiusSm, borderWidth: 2, borderColor: C.accent, backgroundColor: C.tint }}>
        <Row>
          <View style={{ flex: 1 }}>
            <Text style={[s.body, { fontWeight: '800' }]}>{em('🏨')}{pick.name}</Text>
            {pick.area ? <Sub>{pick.area}</Sub> : null}
            {pick.note ? <Sub style={{ color: C.spent }}>{pick.note}</Sub> : <Sub>이 숙소에서 출발하는 코스로 짜요.</Sub>}
          </View>
          <Button small kind="ghost" title="바꾸기" onPress={() => onPick(null)} testID="own-hotel-change" />
        </Row>
      </View>
    );
  return (
    <View style={{ marginTop: 6 }}>
      <Field label="숙소 이름으로 검색" value={text} onChangeText={onText} placeholder={draft ? `${draft.city} 호텔 이름 (예: 시티 호텔)` : '먼저 도시를 골라 주세요'} testID="auto-own-hotel" />
      {loading && q ? <Sub>찾는 중…</Sub> : null}
      {hits.map((h) => (
        <Pressable key={h.id} onPress={() => (onPick({ name: h.name, lat: h.lat, lng: h.lng, area: h.area }), onText(h.name))} testID={`own-hotel-hit-${h.id}`} accessibilityRole="button" style={({ pressed }) => ({ paddingVertical: 10, paddingHorizontal: 12, borderRadius: C.radiusSm, borderWidth: 1, borderColor: C.line, backgroundColor: pressed ? C.soft : C.card, marginBottom: 6 })}>
          <Text style={[s.body, { fontWeight: '700' }]}>{em(h.emoji ?? '🏨')}{h.name}</Text>
          <Sub>{h.area}{h.stars ? ` · ${'★'.repeat(h.stars)}` : ''}{h.distanceKm != null ? ` · 중심까지 ${h.distanceKm}km` : ''}</Sub>
        </Pressable>
      ))}
      {q && !loading && !hits.length ? <Sub>검색 결과에 없어요. 아래에 주소를 넣으면 그 주소를 기점으로 짜요.</Sub> : null}
      <Row style={{ gap: 8, alignItems: 'flex-end', marginTop: 4 }}>
        <View style={{ flex: 1 }}>
          <Field label="검색에 없으면 주소로" value={addr} onChangeText={setAddr} placeholder="예: 부산 해운대구 해운대해변로 264" testID="auto-own-addr" />
        </View>
        <View style={{ marginBottom: 12 }}>
          <Button
            small
            kind="secondary"
            title={finding ? '찾는 중…' : '이 주소로'}
            disabled={!addr.trim() || finding}
            testID="auto-own-addr-go"
            onPress={async () => {
              setFinding(true);
              const g = await geocodeAddress(addr.trim(), draft?.country);
              setFinding(false);
              const name = text.trim() || '내 숙소';
              onPick(g ? { name, lat: g.lat, lng: g.lng, area: addr.trim() } : { name, area: addr.trim(), note: '주소 위치를 찾지 못해 시내 중심을 기점으로 짜요 (테스트판은 주소 검색이 막혀 있을 수 있어요).' });
            }}
          />
        </View>
      </Row>
    </View>
  );
}

function EditIcon({ icon, label, onPress, disabled, danger, testID }: { icon: 'chevron-up' | 'chevron-down' | 'create-outline' | 'trash-outline'; label: string; onPress: () => void; disabled?: boolean; danger?: boolean; testID?: string }) {
  const color = danger ? C.spent : C.accentInk;
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={4} accessibilityRole="button" accessibilityLabel={label} testID={testID} style={({ pressed }) => ({ width: 34, height: 34, borderRadius: 10, borderWidth: 1.5, borderColor: danger ? C.spent : C.accent, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? C.tint : C.card, opacity: disabled ? 0.3 : 1 })}>
      <Ionicons name={icon} size={17} color={color} />
    </Pressable>
  );
}
