<script lang="ts">
  import { invoke } from '@tauri-apps/api/core';
  import { Store } from '@tauri-apps/plugin-store';
  import { Apple, Droplet, Plus, Trash2, Calendar, History, Target, Search, X } from 'lucide-svelte';
  import MacroRing from '$lib/components/MacroRing.svelte';
  import DateNavigator from '$lib/components/DateNavigator.svelte';
  import Modal from '$lib/components/Modal.svelte';
  import ServingFields from '$lib/components/ServingFields.svelte';
  import { localDateString, rollDisplayedDay } from '$lib/localDate';
  import { openHistoryDay, selectToday } from '$lib/historyDay';
  import { afterEvent } from '$lib/afterEvent';
  import { filterFoodsByName } from '$lib/myFoodsSearch';
  import { createLatestRequest } from '$lib/latestRequest';
  import {
    closedLookupDialog,
    finishLookupClose,
    openLookupDialog,
    requestAmountLog,
    requestAmountLogFromKey,
    requestLookupClose,
    type AmountLog,
  } from '$lib/lookupDialog';

  /**
   * Grow a textarea to its text so a long food name stays visible.
   * `overflow: hidden` makes `height: auto` report only the rows already
   * on screen, so the measurement starts from a collapsed box. The saved
   * name is applied after this action runs, and a narrower window wraps
   * the same name onto more lines, so both of those fit again.
   */
  function fitFoodName(node: HTMLTextAreaElement, _name: string) {
    let width = -1;
    let fitting = false;
    const fit = () => {
      if (fitting) return;
      fitting = true;
      node.style.height = '0px';
      node.style.height = `${node.scrollHeight}px`;
      width = node.clientWidth;
      fitting = false;
    };
    const fitIfWidthChanged = () => {
      if (node.clientWidth === width) return;
      fit();
    };
    node.addEventListener('input', fit);
    const observer = new ResizeObserver(fitIfWidthChanged);
    observer.observe(node);
    queueMicrotask(fit);
    return {
      update() {
        queueMicrotask(fit);
      },
      destroy() {
        node.removeEventListener('input', fit);
        observer.disconnect();
      },
    };
  }

  interface Goal { calories_kcal: number; protein_g: number; fat_g: number; carbs_g: number; fiber_g: number; hydration_oz: number; }
  interface IntakeEntry { id: number; log_date: string; description: string; amount: number; unit: string; calories_kcal: number; protein_g: number; fat_g: number; carbs_g: number; fiber_g: number; fluid_oz: number; meal?: string; source: string; }
  interface DailyTotals { log_date: string; calories_kcal: number; protein_g: number; fat_g: number; carbs_g: number; fiber_g: number; fluid_oz: number; entry_count: number; }

  interface UsdaHit { fdc_id: number; description: string; data_type?: string; brand_owner?: string; }
  interface FoodPortion { label: string; grams: number; }
  interface MacroNutrients { kcal: number; protein: number; fat: number; carbs: number; fiber: number; }
  interface CachedFood { fdc_id: number; description: string; nutrients_per_100g: MacroNutrients; portions: FoodPortion[]; }

  const initialDay = localDateString();
  let today = $state(initialDay);
  let currentDate = $state(initialDay);
  let activeTab = $state<'today' | 'history' | 'goals'>('today');

  let goals = $state<Goal | null>(null);
  let entries = $state<IntakeEntry[]>([]);
  let totals = $state<DailyTotals | null>(null);
  let averages7 = $state<any>(null);
  let history = $state<any[]>([]);

  let waterOz = $state(8);
  let showCustomForm = $state(false);
  let custom = $state({ name: 'Greek yogurt', kcal: 100, protein: 10, fat: 2, carbs: 8, fiber: 0, amount: 100, unit: 'g', density: '' });

  // Food search. `hiding` stays mounted so the × click does not remove the form.
  let foodDialog = $state(closedLookupDialog());
  let foodDialogCloseTimer: ReturnType<typeof setTimeout> | undefined;
  let foodSearchFocusTimer: ReturnType<typeof setTimeout> | undefined;

  // Custom foods
  interface CustomFood {
    id: number;
    name: string;
    kcal_per_100g: number;
    protein_per_100g: number;
    fat_per_100g: number;
    carbs_per_100g: number;
    fiber_per_100g: number;
    basis_unit: string;
    density_g_per_ml: number | null;
  }

  let customFoods = $state<CustomFood[]>([]);
  let myFoodsVisible = $state(false);
  let myFoodsMounted = $state(false);
  let myFoodsQuery = $state('');
  /** Name field that is focused, so a rename cannot filter that row away mid-edit. */
  let editingFoodId = $state<number | null>(null);

  const visibleCustomFoods = $derived(
    filterFoodsByName(customFoods, myFoodsQuery, editingFoodId === null ? [] : [editingFoodId]),
  );

  // Logging from My Foods (amount, unit, optional nutrient override)
  let activeLogFoodId = $state<number | null>(null);
  let logAmount = $state(100);
  let logUnit = $state('g');
  let usdaAmount = $state(0);
  let usdaUnit = $state('g');
  let useNutrientOverride = $state(false);
  let overrideNutrients = $state({ kcal: 0, protein: 0, fat: 0, carbs: 0, fiber: 0 });
  let foodQuery = $state('');
  let searchResults = $state<UsdaHit[]>([]);
  let isSearching = $state(false);
  let selectedFood = $state<CachedFood | null>(null);
  let selectedPortionIndex = $state(0);
  let portionMultiplier = $state(1.0);
  let apiKey = $state('');
  let store: Store | null = null;

  let status = $state('');
  let isLoading = $state(false);

  // Search-specific state
  let searchError = $state('');

  async function initStore() {
    if (!store) {
      store = await Store.load('settings.json');
      const savedKey = await store.get<string>('usdaApiKey');
      if (savedKey) apiKey = savedKey;
    }
  }

  async function saveApiKey() {
    await initStore();
    if (store) {
      await store.set('usdaApiKey', apiKey.trim());
      await store.save();
      status = 'API key saved';
      setTimeout(() => { if (status === 'API key saved') status = ''; }, 1500);
    }
  }

  // Custom Foods management
  async function loadCustomFoods() {
    customFoods = await invoke('get_custom_foods_cmd');
  }

  function densityOrNull(text: string): number | null {
    const trimmed = text.trim();
    if (!trimmed) return null;
    const value = Number(trimmed);
    return Number.isFinite(value) ? value : null;
  }

  async function gramsFor(amount: number, unit: string, density: number | null): Promise<number> {
    return await invoke('grams_for_serving_cmd', {
      serving: { amount, unit, density_g_per_ml: density }
    });
  }

  async function saveCurrentAsCustomFood() {
    if (!custom.name.trim() || custom.amount <= 0) return;
    try {
      await invoke('save_custom_food_from_label_cmd', {
        label: {
          name: custom.name.trim(),
          amount: custom.amount,
          unit: custom.unit,
          density_g_per_ml: densityOrNull(custom.density),
          kcal: custom.kcal,
          protein: custom.protein,
          fat: custom.fat,
          carbs: custom.carbs,
          fiber: custom.fiber,
        }
      });
      await loadCustomFoods();
      status = 'Saved to My Foods';
      setTimeout(() => { if (status === 'Saved to My Foods') status = ''; }, 1500);
    } catch (e: any) {
      status = 'Error: ' + (e?.message || e);
    }
  }

  async function updateCustomFood(food: CustomFood) {
    await invoke('save_custom_food_cmd', { food });
    await loadCustomFoods();
  }

  async function deleteCustomFood(id: number) {
    await invoke('delete_custom_food_cmd', { id });
    await loadCustomFoods();
  }

  async function logFromCustomFood(food: CustomFood, amount: number, unit: string) {
    if (amount <= 0) return;
    try {
      const grams = await gramsFor(amount, unit, food.density_g_per_ml);
      const factor = grams / 100;
      const scaled = {
        kcal: food.kcal_per_100g * factor,
        protein: food.protein_per_100g * factor,
        fat: food.fat_per_100g * factor,
        carbs: food.carbs_per_100g * factor,
        fiber: food.fiber_per_100g * factor,
      };

      await invoke('log_intake_cmd', {
        input: {
          log_date: currentDate,
          description: food.name,
          amount,
          unit,
          grams,
          calories_kcal: scaled.kcal,
          protein_g: scaled.protein,
          fat_g: scaled.fat,
          carbs_g: scaled.carbs,
          fiber_g: scaled.fiber,
          fluid_oz: 0,
          meal: 'Snack',
          source: 'custom'
        }
      });

      await loadAll();
      status = `Logged ${amount} ${unit} of ${food.name}`;
      setTimeout(() => { if (status.startsWith('Logged')) status = ''; }, 1500);
    } catch (e: any) {
      status = 'Error: ' + (e?.message || e);
    }
  }

  function startLoggingFood(food: CustomFood) {
    activeLogFoodId = food.id;
    logAmount = 100;
    logUnit = food.basis_unit || 'g';
    useNutrientOverride = false;

    const factor = 100 / 100;
    overrideNutrients = {
      kcal: food.kcal_per_100g * factor,
      protein: food.protein_per_100g * factor,
      fat: food.fat_per_100g * factor,
      carbs: food.carbs_per_100g * factor,
      fiber: food.fiber_per_100g * factor,
    };
  }

  async function confirmLogFromMyFoods(food: CustomFood) {
    if (logAmount <= 0) return;
    try {
      const grams = await gramsFor(logAmount, logUnit, food.density_g_per_ml);
      let finalValues;

      if (useNutrientOverride) {
        finalValues = { ...overrideNutrients };
      } else {
        const factor = grams / 100;
        finalValues = {
          kcal: food.kcal_per_100g * factor,
          protein: food.protein_per_100g * factor,
          fat: food.fat_per_100g * factor,
          carbs: food.carbs_per_100g * factor,
          fiber: food.fiber_per_100g * factor,
        };
      }

      await invoke('log_intake_cmd', {
        input: {
          log_date: currentDate,
          description: food.name,
          amount: logAmount,
          unit: logUnit,
          grams,
          calories_kcal: finalValues.kcal,
          protein_g: finalValues.protein,
          fat_g: finalValues.fat,
          carbs_g: finalValues.carbs,
          fiber_g: finalValues.fiber,
          fluid_oz: 0,
          meal: 'Snack',
          source: 'custom'
        }
      });

      await loadAll();
      activeLogFoodId = null;
      status = `Logged ${logAmount} ${logUnit} of ${food.name}`;
      setTimeout(() => { if (status.startsWith('Logged')) status = ''; }, 1500);
    } catch (e: any) {
      status = 'Error: ' + (e?.message || e);
    }
  }

  let loadGeneration = 0;

  async function loadAll() {
    const date = currentDate;
    const generation = ++loadGeneration;
    isLoading = true;
    try {
      const [nextGoals, nextEntries, nextTotals, nextAverages, nextHistory] = await Promise.all([
        invoke('get_goals_cmd'),
        invoke('get_entries_for_date_cmd', { date }),
        invoke('get_daily_totals_cmd', { date }),
        invoke('get_averages_cmd', { days: 7 }),
        invoke('get_history_summary_cmd', { limit: 14 }),
      ]);
      if (generation !== loadGeneration) return;
      goals = nextGoals as Goal;
      entries = nextEntries as IntakeEntry[];
      totals = nextTotals as DailyTotals;
      averages7 = nextAverages;
      history = nextHistory as any[];
    } catch (e: any) {
      if (generation === loadGeneration) status = 'Error: ' + (e?.message || e);
    }
    finally {
      if (generation === loadGeneration) isLoading = false;
    }
  }

  function requestLogWater() {
    afterEvent(() => { void logWater(); });
  }

  async function logWater() {
    if (waterOz <= 0) return;
    await invoke('log_intake_cmd', { input: { log_date: currentDate, description: 'Water', amount: waterOz, unit: 'fl oz', grams: null, calories_kcal: 0, protein_g: 0, fat_g: 0, carbs_g: 0, fiber_g: 0, fluid_oz: waterOz, meal: null, source: 'water' } });
    await loadAll();
  }

  function requestLogCustom() {
    afterEvent(() => { void logCustomEntry(); });
  }

  function closeCustomForm() {
    afterEvent(() => { showCustomForm = false; });
  }

  async function logCustomEntry() {
    if (!custom.name.trim() || custom.amount <= 0) return;
    try {
      const grams = await gramsFor(custom.amount, custom.unit, densityOrNull(custom.density));
      await invoke('log_intake_cmd', { input: { log_date: currentDate, description: custom.name, amount: custom.amount, unit: custom.unit, grams, calories_kcal: custom.kcal, protein_g: custom.protein, fat_g: custom.fat, carbs_g: custom.carbs, fiber_g: custom.fiber, fluid_oz: 0, meal: 'Snack', source: 'custom' } });
      showCustomForm = false;
      await loadAll();
    } catch (e: any) {
      status = 'Error: ' + (e?.message || e);
    }
  }

  function requestDeleteEntry(id: number) {
    afterEvent(() => { void deleteEntry(id); });
  }

  async function deleteEntry(id: number) { await invoke('delete_entry_cmd', { id }); await loadAll(); }

  let searchTimeout: any;
  const searchRequests = createLatestRequest();
  const detailRequests = createLatestRequest();
  // Plain counter, not state: bumping it must not re-render the amount form.
  let previewEpoch = 0;

  function cancelLookupWork() {
    clearTimeout(searchTimeout);
    searchRequests.invalidate();
    detailRequests.invalidate();
    previewEpoch += 1;
  }

  async function performSearch(immediate = false) {
    const query = foodQuery.trim();
    if (!query) { 
      searchResults = []; 
      searchError = ''; 
      return; 
    }
    if (query.length < 2) return;

    const request = searchRequests.start();
    isSearching = true;
    searchError = '';

    try {
      const key = apiKey.trim() || 'DEMO_KEY';
      const results: UsdaHit[] = await invoke('search_usda_foods_cmd', { query, apiKey: key });
      if (!searchRequests.isCurrent(request)) return;
      searchResults = results;
    } catch (e: any) {
      if (!searchRequests.isCurrent(request)) return;
      searchResults = [];
      const msg = e?.message || String(e) || 'Unknown error';
      searchError = msg.includes('rate') || msg.includes('429') 
        ? 'USDA rate limit reached. Wait a minute or use a valid API key.' 
        : `Search failed: ${msg}`;
      console.error('USDA search error:', e);
    } finally {
      if (searchRequests.isCurrent(request)) isSearching = false;
    }
  }

  function onSearchInput() { 
    clearTimeout(searchTimeout); 
    searchTimeout = setTimeout(() => performSearch(), 300); 
  }

  function onSearchKeydown(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault();
      clearTimeout(searchTimeout);
      performSearch(true);
    }
  }

  let detailLoading = $state(false);

  function selectFood(hit: UsdaHit) {
    afterEvent(() => { void loadFoodDetails(hit); });
  }

  async function loadFoodDetails(hit: UsdaHit) {
    const request = detailRequests.start();
    detailLoading = true;
    searchError = '';

    try {
      const key = apiKey.trim() || 'DEMO_KEY';
      const food: CachedFood = await invoke('fetch_usda_food_details_cmd', { fdcId: hit.fdc_id, apiKey: key });
      if (!detailRequests.isCurrent(request)) return;
      selectedFood = food;
      selectedPortionIndex = 0; 
      portionMultiplier = 1;
      usdaAmount = 0;
      usdaUnit = 'g';
    } catch (e: any) {
      if (!detailRequests.isCurrent(request)) return;
      const msg = e?.message || String(e) || 'Unknown error';
      searchError = `Failed to load food details: ${msg}`;
      console.error('selectFood error:', e);
      selectedFood = null;
    } finally {
      if (detailRequests.isCurrent(request)) detailLoading = false;
    }
  }

  let previewNutrients = $state<MacroNutrients | null>(null);
  let previewLoading = $state(false);

  $effect(() => {
    if (!selectedFood) {
      previewNutrients = null;
      previewLoading = false;
      return;
    }

    const food = selectedFood;
    const p = food.portions[selectedPortionIndex];
    const typedAmount = usdaAmount;
    const typedUnit = usdaUnit;
    const portionGrams = (p?.grams > 0 ? p.grams : 100) * portionMultiplier;

    const epoch = previewEpoch;
    previewLoading = true;
    let cancelled = false;
    const stillCurrent = () => !cancelled && epoch === previewEpoch;
    const gramsPromise = typedAmount > 0
      ? gramsFor(typedAmount, typedUnit, null)
      : Promise.resolve(portionGrams);
    gramsPromise
      .then((g) => {
        if (!stillCurrent()) return;
        return invoke('scale_nutrients_cmd', {
          nutrients: food.nutrients_per_100g,
          grams: g
        }).then((res: any) => {
          if (!stillCurrent()) return;
          previewNutrients = res;
        });
      })
      .catch(() => {
        if (!stillCurrent()) return;
        previewNutrients = null;
      })
      .finally(() => {
        if (!stillCurrent()) return;
        previewLoading = false;
      });
    return () => {
      cancelled = true;
    };
  });

  let logging = $state(false);
  // Plain flag, not state: claiming the click must not rewrite the log button.
  let amountLogPending = false;

  function claimAmountLog(decision: { accepted: boolean }) {
    if (!decision.accepted) return false;
    amountLogPending = true;
    const generation = foodDialog.generation;
    afterEvent(() => { void runAmountLog(generation); });
    return true;
  }

  function queueAmountLog() {
    return claimAmountLog(requestAmountLog({ dialog: foodDialog, pending: amountLogPending }));
  }

  function onAmountKeydown(event: KeyboardEvent) {
    const decision = requestAmountLogFromKey(
      { dialog: foodDialog, pending: amountLogPending } satisfies AmountLog,
      event.key,
    );
    if (!claimAmountLog(decision)) return;
    event.preventDefault();
  }

  function logSelectedFood() {
    queueAmountLog();
  }

  async function runAmountLog(generation: number) {
    if (!selectedFood || foodDialog.phase !== 'open' || foodDialog.generation !== generation) {
      if (foodDialog.generation === generation) amountLogPending = false;
      return;
    }

    logging = true;

    try {
      const p = selectedFood.portions[selectedPortionIndex];
      const typed = usdaAmount > 0;
      const g = typed
        ? await gramsFor(usdaAmount, usdaUnit, null)
        : (p.grams > 0 ? p.grams : 100) * portionMultiplier;

      const scaled: MacroNutrients = await invoke('scale_nutrients_cmd', {
        nutrients: selectedFood.nutrients_per_100g,
        grams: g
      });

      await invoke('log_intake_cmd', {
        input: {
          log_date: currentDate,
          fdc_id: selectedFood.fdc_id,
          description: selectedFood.description,
          amount: typed ? usdaAmount : portionMultiplier,
          unit: typed ? usdaUnit : p.label,
          grams: g,
          calories_kcal: scaled.kcal,
          protein_g: scaled.protein,
          fat_g: scaled.fat,
          carbs_g: scaled.carbs,
          fiber_g: scaled.fiber,
          fluid_oz: 0,
          meal: null,
          source: 'usda'
        }
      });

      if (foodDialog.generation !== generation || foodDialog.phase !== 'open') return;
      dismissFoodModal();
      amountLogPending = false;
      await loadAll();
    } catch (e: any) {
      amountLogPending = false;
      searchError = `Failed to log food: ${e?.message || e}`;
      console.error('logSelectedFood error:', e);
    } finally {
      logging = false;
    }
  }

  function resetLookupFields() {
    cancelLookupWork();
    foodQuery = '';
    searchResults = [];
    searchError = '';
    selectedFood = null;
    selectedPortionIndex = 0;
    portionMultiplier = 1;
    usdaAmount = 0;
    usdaUnit = 'g';
    detailLoading = false;
    isSearching = false;
    logging = false;
    amountLogPending = false;
    previewNutrients = null;
    previewLoading = false;
  }

  function dismissFoodModal() {
    const result = requestLookupClose(foodDialog);
    if (!result.accepted) return;
    // Hide in place. Leave the amount inputs mounted until a later turn.
    cancelLookupWork();
    foodDialog = result.dialog;
    const generation = result.dialog.generation;
    clearTimeout(foodDialogCloseTimer);
    clearTimeout(foodSearchFocusTimer);
    foodDialogCloseTimer = setTimeout(() => {
      const finished = finishLookupClose(foodDialog, generation);
      if (finished === foodDialog) return;
      resetLookupFields();
      foodDialog = finished;
    }, 0);
  }

  function openFoodSearch() {
    clearTimeout(foodDialogCloseTimer);
    clearTimeout(foodSearchFocusTimer);
    resetLookupFields();
    foodDialog = openLookupDialog(foodDialog);
    foodSearchFocusTimer = setTimeout(() => {
      if (foodDialog.phase !== 'open') return;
      (document.getElementById('food-search-input') as HTMLInputElement | null)?.focus();
    }, 60);
  }

  function applyDate(d: string) {
    currentDate = d;
    void loadAll();
  }

  function changeDate(d: string) {
    afterEvent(() => applyDate(d));
  }

  function showHistoryDay(logDate: string) {
    afterEvent(() => {
      const next = openHistoryDay(logDate);
      activeTab = next.tab;
      applyDate(next.date);
    });
  }

  function showToday() {
    afterEvent(() => {
      const next = selectToday(localDateString());
      today = next.date;
      activeTab = next.tab;
      applyDate(next.date);
    });
  }

  function showHistoryTab() {
    afterEvent(() => { activeTab = 'history'; });
  }

  function showGoalsTab() {
    afterEvent(() => { activeTab = 'goals'; });
  }

  function focusMyFoodsSearch() {
    if (!myFoodsVisible) return;
    const search = document.getElementById('my-foods-search');
    if (!search) return;
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      active !== document.body &&
      active.id !== 'my-foods-open'
    ) {
      return;
    }
    search.focus();
  }

  function openMyFoods() {
    myFoodsQuery = '';
    editingFoodId = null;
    myFoodsVisible = true;
    myFoodsMounted = true;
    afterEvent(() => {
      void loadCustomFoods().finally(focusMyFoodsSearch);
      focusMyFoodsSearch();
    });
  }

  function clearMyFoodsSearch() {
    afterEvent(() => {
      myFoodsQuery = '';
      document.getElementById('my-foods-search')?.focus();
    });
  }

  function onMyFoodsSearchKeydown(e: KeyboardEvent) {
    if (e.key !== 'Escape' || myFoodsQuery.length === 0) return;
    e.preventDefault();
    e.stopPropagation();
    myFoodsQuery = '';
  }

  function onFoodNameFocus(id: number) {
    editingFoodId = id;
  }

  function onFoodNameBlur(food: CustomFood) {
    const id = food.id;
    void updateCustomFood(food);
    afterEvent(() => {
      if (editingFoodId === id) editingFoodId = null;
    });
  }

  function dismissMyFoods() {
    if (!myFoodsVisible) return;
    myFoodsVisible = false;
    afterEvent(() => {
      if (myFoodsVisible) return;
      const active = document.activeElement;
      if (active instanceof HTMLElement && active.closest('[aria-hidden="true"]')) {
        document.getElementById('my-foods-open')?.focus();
      }
      myFoodsMounted = false;
    });
  }

  function requestDeleteCustomFood(id: number) {
    afterEvent(() => { void deleteCustomFood(id); });
  }

  function closeFoodLogPanel() {
    afterEvent(() => { activeLogFoodId = null; });
  }

  function syncClock(now = new Date()) {
    const next = rollDisplayedDay(currentDate, today, now);
    const dateChanged = next.currentDate !== currentDate;
    today = next.today;
    if (dateChanged) changeDate(next.currentDate);
  }

  const progress = $derived(goals && totals ? {
    kcal: { cur: totals.calories_kcal, goal: goals.calories_kcal, unit: 'kcal', color: '#10b981' },
    pro:  { cur: totals.protein_g, goal: goals.protein_g, unit: 'g', color: '#f59e0b' },
    fat:  { cur: totals.fat_g, goal: goals.fat_g, unit: 'g', color: '#f43f5e' },
    carb: { cur: totals.carbs_g, goal: goals.carbs_g, unit: 'g', color: '#8b5cf6' },
    fib:  { cur: totals.fiber_g, goal: goals.fiber_g, unit: 'g', color: '#14b8a6' },
    water:{ cur: totals.fluid_oz, goal: goals.hydration_oz, unit: 'oz', color: '#0ea5e9' },
  } : null);

  $effect(() => {
    initStore();
    loadAll();
    loadCustomFoods();
  });

  $effect(() => {
    const timer = setInterval(() => syncClock(), 30_000);
    const onFocus = () => syncClock();
    const onVisible = () => {
      if (document.visibilityState === 'visible') syncClock();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
    };
  });

  function handleKey(e: KeyboardEvent) {
    if (e.key === '/' && document.activeElement?.tagName !== 'INPUT') {
      e.preventDefault();
      (document.getElementById('water-input') as HTMLInputElement)?.focus();
    }
  }
</script>

<svelte:window onkeydown={handleKey} />

<div class="flex h-screen bg-slate-50 overflow-hidden">
  <!-- Sidebar -->
  <div class="w-60 bg-white border-r flex flex-col shrink-0">
    <div class="px-5 pt-6 pb-5 flex items-center gap-3 border-b">
      <div class="flex -space-x-1">
        <div class="w-8 h-8 bg-emerald-600 rounded-2xl flex items-center justify-center ring-2 ring-white"><Apple class="w-4.5 h-4.5 text-white"/></div>
        <div class="w-8 h-8 bg-sky-500 rounded-2xl flex items-center justify-center ring-2 ring-white"><Droplet class="w-4.5 h-4.5 text-white"/></div>
      </div>
      <div>
        <div class="font-semibold text-xl tracking-tighter">NomNom Nanny</div>
        <div class="text-[10px] text-emerald-600 -mt-1">daily nutrition companion</div>
      </div>
    </div>

    <nav class="px-3 py-4 text-sm">
      <button type="button" onclick={showToday} class="w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl mb-1 {activeTab==='today' ? 'bg-emerald-50 text-emerald-700 font-medium' : 'hover:bg-slate-100 text-slate-600'}"><Calendar class="w-4 h-4"/> Today</button>
      <button type="button" onclick={showHistoryTab} class="w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl mb-1 {activeTab==='history' ? 'bg-emerald-50 text-emerald-700 font-medium' : 'hover:bg-slate-100 text-slate-600'}"><History class="w-4 h-4"/> History</button>
      <button type="button" onclick={showGoalsTab} class="w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl {activeTab==='goals' ? 'bg-emerald-50 text-emerald-700 font-medium' : 'hover:bg-slate-100 text-slate-600'}"><Target class="w-4 h-4"/> Goals</button>
    </nav>

    <div class="mt-auto p-4 border-t text-[11px] text-slate-400">All data local • Press / for water</div>
  </div>

  <!-- Main -->
  <div class="flex-1 flex flex-col overflow-hidden">
    <div class="h-14 border-b bg-white flex items-center px-6 justify-between shrink-0 min-w-0 gap-3">
      <div class="min-w-0 flex-1">
        {#if activeTab === 'today'}<DateNavigator date={currentDate} today={today} onChange={changeDate} />{/if}
        {#if activeTab === 'history'}<div class="font-semibold text-xl">History (last 14 days)</div>{/if}
        {#if activeTab === 'goals'}<div class="font-semibold text-xl">Your Daily Goals</div>{/if}
      </div>
      <div class="text-xs text-slate-400">{status || (isLoading ? 'Loading…' : '')}</div>
    </div>

    {#if activeTab === 'today'}
      <div class="flex-1 overflow-auto p-6 space-y-6">
        {#if progress && goals}
          <div class="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
            <MacroRing label="Calories" current={progress.kcal.cur} goal={progress.kcal.goal} unit="kcal" color={progress.kcal.color}/>
            <MacroRing label="Protein" current={progress.pro.cur} goal={progress.pro.goal} unit="g" color={progress.pro.color}/>
            <MacroRing label="Fat" current={progress.fat.cur} goal={progress.fat.goal} unit="g" color={progress.fat.color}/>
            <MacroRing label="Carbs" current={progress.carb.cur} goal={progress.carb.goal} unit="g" color={progress.carb.color}/>
            <MacroRing label="Fiber" current={progress.fib.cur} goal={progress.fib.goal} unit="g" color={progress.fib.color}/>
            <MacroRing label="Water" current={progress.water.cur} goal={progress.water.goal} unit="oz" color={progress.water.color} icon={Droplet}/>
          </div>
        {/if}

        <div class="bg-white border rounded-3xl p-5">
          <div class="text-sm font-semibold text-slate-600 mb-3">Quick add</div>
          <div class="flex flex-wrap gap-3">
            <div class="flex items-center bg-sky-50 border border-sky-100 rounded-2xl pl-4 pr-2 py-1.5 gap-2">
              <Droplet class="w-4 h-4 text-sky-500"/>
              <input id="water-input" type="number" bind:value={waterOz} class="w-14 font-mono text-lg bg-transparent border-0 p-0"/>
              <span class="text-sm text-sky-600 pr-1">fl oz water</span>
              <button type="button" onclick={requestLogWater} class="px-5 py-2 bg-sky-500 hover:bg-sky-600 text-white text-sm font-medium rounded-2xl flex items-center gap-1"><Plus class="w-3.5 h-3.5"/>Log</button>
            </div>

            <button onclick={() => showCustomForm = !showCustomForm} class="px-5 py-2.5 border rounded-2xl text-sm font-medium flex items-center gap-2"><Plus class="w-4 h-4"/>Manual entry</button>
            <button onclick={openFoodSearch} class="px-5 py-2.5 border border-emerald-200 text-emerald-700 hover:bg-emerald-50 rounded-2xl text-sm font-medium flex items-center gap-2"><Search class="w-4 h-4"/>Search real foods (USDA)</button>
            <button type="button" id="my-foods-open" onclick={openMyFoods} class="px-5 py-2.5 border border-amber-200 text-amber-700 hover:bg-amber-50 rounded-2xl text-sm font-medium flex items-center gap-2">
              My Foods ({customFoods.length})
            </button>
            <div class="text-[10px] text-slate-400 self-center ml-1">Tip: Use "Search real foods" for accurate data from the USDA database</div>
          </div>

          {#if showCustomForm}
            <div class="mt-4 p-4 bg-slate-50 rounded-2xl space-y-3 text-sm">
              <div class="text-xs text-slate-500">
                Use this for homemade foods or items not in the USDA database. Enter the <strong>total</strong> nutrients for the amount below. mL and fl oz use a density of 1 g/mL unless you set one (oil is about 0.91, milk about 1.03).
              </div>
              <ServingFields bind:amount={custom.amount} bind:unit={custom.unit} bind:density={custom.density} />

              <div class="grid grid-cols-1 md:grid-cols-6 gap-3">
                <!-- Name -->
                <div class="md:col-span-6">
                  <div class="text-[10px] text-slate-500 mb-0.5">Food name</div>
                  <input 
                    bind:value={custom.name} 
                    placeholder="e.g. My homemade chicken salad" 
                    class="w-full border rounded-xl px-3 py-2"
                  />
                </div>

                <!-- Nutrients -->
                <div>
                  <div class="text-[10px] text-slate-500 mb-0.5">Total kcal</div>
                  <input type="number" bind:value={custom.kcal} placeholder="e.g. 320" class="w-full border rounded-xl px-3 py-2"/>
                </div>
                <div>
                  <div class="text-[10px] text-slate-500 mb-0.5">Protein (g)</div>
                  <input type="number" bind:value={custom.protein} step="0.1" placeholder="e.g. 28" class="w-full border rounded-xl px-3 py-2"/>
                </div>
                <div>
                  <div class="text-[10px] text-slate-500 mb-0.5">Fat (g)</div>
                  <input type="number" bind:value={custom.fat} step="0.1" placeholder="e.g. 12" class="w-full border rounded-xl px-3 py-2"/>
                </div>
                <div>
                  <div class="text-[10px] text-slate-500 mb-0.5">Carbs (g)</div>
                  <input type="number" bind:value={custom.carbs} step="0.1" placeholder="e.g. 8" class="w-full border rounded-xl px-3 py-2"/>
                </div>
                <div>
                  <div class="text-[10px] text-slate-500 mb-0.5">Fiber (g)</div>
                  <input type="number" bind:value={custom.fiber} step="0.1" placeholder="e.g. 3" class="w-full border rounded-xl px-3 py-2"/>
                </div>

                <!-- Actions -->
                <div class="md:col-span-6 flex gap-2 justify-end pt-1">
                  <button type="button" onclick={closeCustomForm} class="px-4 py-2 text-slate-600 hover:text-slate-800">Cancel</button>
                  <button type="button" onclick={requestLogCustom} class="px-6 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-medium">Add to log</button>
                  <button onclick={saveCurrentAsCustomFood} class="px-4 py-2 border border-amber-300 text-amber-700 hover:bg-amber-50 rounded-xl text-sm">
                    Save as Custom Food
                  </button>
                </div>
              </div>
            </div>
          {/if}
        </div>

        <div class="bg-white border rounded-3xl overflow-hidden">
          <div class="px-5 py-3 border-b bg-slate-50/60 font-semibold flex justify-between">
            <div>{currentDate === today ? "Today's log" : `Log for ${currentDate}`} ({entries.length})</div>
            {#if averages7}<div class="text-xs text-slate-500">7-day avg: {averages7.calories_kcal.toFixed(0)} kcal</div>{/if}
          </div>
          {#if entries.length === 0}
            <div class="p-8 text-center text-slate-400 text-sm">No entries yet — try the quick add buttons above.</div>
          {:else}
            <div class="divide-y text-sm">
              {#each entries as e (e.id)}
                <div class="px-5 py-3 flex justify-between gap-3 group hover:bg-slate-50">
                  <div class="min-w-0 break-words"><span class="font-medium whitespace-pre-wrap">{e.description}</span> <span class="text-slate-400 whitespace-nowrap">({e.amount} {e.unit})</span></div>
                  <div class="flex items-center gap-3 text-xs tabular-nums shrink-0">
                    <span class="text-emerald-600">{e.calories_kcal.toFixed(0)} kcal</span>
                    <span>{e.protein_g.toFixed(1)}p</span>
                    <span>{e.fat_g.toFixed(1)}f</span>
                    <span>{e.carbs_g.toFixed(1)}c</span>
                    <span>{e.fiber_g.toFixed(1)} fib</span>
                    {#if e.fluid_oz > 0}<span class="text-sky-600">{e.fluid_oz.toFixed(1)} oz</span>{/if}
                    <button type="button" onclick={() => requestDeleteEntry(e.id)} class="opacity-0 group-hover:opacity-100 text-rose-500"><Trash2 class="w-4 h-4"/></button>
                  </div>
                </div>
              {/each}
            </div>
          {/if}
        </div>
      </div>
    {/if}

    {#if activeTab === 'history'}
      <div class="p-6 overflow-auto">
        <p class="text-sm text-slate-500 mb-3">Open a day to see the foods, amounts, and macros.</p>
        <div class="bg-white border rounded-3xl overflow-hidden">
          <table class="w-full text-sm">
            <thead class="bg-slate-50 text-slate-500"><tr><th class="text-left px-5 py-3">Date</th><th>Calories</th><th>Protein</th><th>Water</th><th>Items</th></tr></thead>
            <tbody class="divide-y">
              {#each history as d}<tr class="hover:bg-emerald-50 cursor-pointer" onclick={() => showHistoryDay(d.log_date)}>
                <td class="px-5 py-3 font-medium">{d.log_date}</td>
                <td class="text-center tabular-nums">{d.calories_kcal.toFixed(0)}</td>
                <td class="text-center tabular-nums">{d.protein_g.toFixed(1)}g</td>
                <td class="text-center text-sky-600 tabular-nums">{d.fluid_oz.toFixed(1)}oz</td>
                <td class="text-center text-slate-400">{d.entry_count}</td>
              </tr>{/each}
            </tbody>
          </table>
        </div>
      </div>
    {/if}

    {#if activeTab === 'goals'}
      <div class="p-6 max-w-2xl space-y-6">
        <!-- Daily Goals -->
        <div class="bg-white border rounded-3xl p-6">
          <div class="font-semibold mb-4">Edit daily targets</div>
          {#if goals}
            <div class="grid grid-cols-2 gap-4">
              {#each [['Calories (kcal)', 'calories_kcal'], ['Protein (g)', 'protein_g'], ['Fat (g)', 'fat_g'], ['Carbs (g)', 'carbs_g'], ['Fiber (g)', 'fiber_g'], ['Water (fl oz)', 'hydration_oz']] as [label, key]}
                <label class="block"><span class="text-xs text-slate-500">{label}</span>
                  <input type="number" bind:value={goals[key as keyof Goal]} class="mt-1 w-full border rounded-2xl px-4 py-2.5 text-lg"/>
                </label>
              {/each}
            </div>
            <button onclick={async ()=>{await invoke('update_goals_cmd',{goal:goals}); await loadAll(); status='Saved';}} class="mt-5 w-full py-3 bg-emerald-600 text-white rounded-2xl font-medium">Save Goals</button>
          {/if}
        </div>

        <!-- USDA API Key -->
        <div class="bg-white border rounded-3xl p-6">
          <div class="font-semibold mb-2">USDA FoodData Central API Key</div>
          <p class="text-xs text-slate-500 mb-3">
            Required for the "Search real foods" feature. Get a free key at 
            <a href="https://fdc.nal.usda.gov/api-key-signup" target="_blank" class="text-emerald-600 underline">fdc.nal.usda.gov/api-key-signup</a>
          </p>

          <div class="flex gap-2">
            <input 
              type="password" 
              bind:value={apiKey} 
              placeholder="Paste your USDA API key here"
              class="flex-1 border rounded-2xl px-4 py-2.5 text-sm font-mono"
              onblur={saveApiKey}
            />
            <button 
              onclick={saveApiKey}
              class="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl text-sm font-medium"
            >
              Save
            </button>
          </div>

          <div class="text-[10px] text-slate-400 mt-2">
            Your key is stored securely on your device.
          </div>
        </div>
      </div>
    {/if}
  </div>
</div>

<!-- Food Search Modal -->
<Modal
  open={foodDialog.phase === 'open'}
  keepMounted={foodDialog.phase === 'hiding'}
  onClose={dismissFoodModal}
  title="Search USDA foods"
>
  <div>
    <input 
      id="food-search-input" 
      bind:value={foodQuery} 
      oninput={onSearchInput} 
      onkeydown={onSearchKeydown}
      placeholder="Search foods (e.g. chicken, banana, oats)..." 
      class="w-full border rounded-2xl px-4 py-3 text-lg mb-4"
    />
    {#if !selectedFood}
      {#if isSearching}
        <div class="text-sm py-2 text-slate-500">Searching USDA database…</div>
      {:else if detailLoading}
        <div class="text-sm py-2 text-slate-500">Loading food details…</div>
      {:else if searchError}
        <div class="text-sm p-3 bg-red-50 border border-red-200 text-red-700 rounded-2xl">
          {searchError}
        </div>
      {:else if searchResults.length > 0}
        <div class="text-xs text-slate-500 mb-1 px-1">Click a food to see nutrition info and choose quantity</div>
        <div class="max-h-80 overflow-auto border rounded-2xl divide-y">
          {#each searchResults as h}
            <button onclick={() => selectFood(h)} class="w-full text-left px-4 py-3 hover:bg-emerald-50 text-sm flex justify-between">
              <span>{h.description}</span>
              <span class="text-xs text-slate-400 self-center">{h.data_type}</span>
            </button>
          {/each}
        </div>
      {:else if foodQuery.trim().length > 1}
        <div class="text-sm text-slate-500 py-2">No results found. Try a different term or check your API key in the Goals tab.</div>
      {/if}
    {:else}
      <div class="border rounded-2xl p-4 bg-slate-50 space-y-4">
        <div class="font-medium">{selectedFood.description}</div>

        <div>
          <div class="text-xs text-slate-500 mb-1">Choose base serving</div>
          {#each selectedFood.portions as p, i}
            <button 
              onclick={()=>{selectedPortionIndex=i; portionMultiplier=1;}} 
              class="block w-full text-left px-3 py-1.5 my-0.5 rounded-xl text-sm {selectedPortionIndex===i ? 'bg-emerald-100 border border-emerald-300' : 'hover:bg-white border border-transparent'}">
              {p.label}
            </button>
          {/each}
        </div>

        <div>
          <div class="text-xs text-slate-500 mb-1">Quantity multiplier (or enter exact grams below)</div>
          <div class="flex items-center gap-3">
            <input type="range" min="0.25" max="4" step="0.05" bind:value={portionMultiplier} class="flex-1 accent-emerald-600"/>
            <input 
              type="number" 
              bind:value={portionMultiplier} 
              step="0.05" 
              onkeydown={onAmountKeydown}
              class="w-24 border rounded-xl px-3 py-1.5 text-sm font-mono"
            />
          </div>
          <div class="text-[10px] text-slate-400 mt-1">
            This multiplies the selected serving size.
          </div>
        </div>

        <div>
          <div class="text-xs text-slate-500 mb-1">Or type an amount. Leave it at 0 to use the serving above. mL and fl oz use 1 g/mL.</div>
          <ServingFields bind:amount={usdaAmount} bind:unit={usdaUnit} showDensity={false} onEnter={logSelectedFood} />
        </div>

        {#if previewLoading}
          <div class="p-3 bg-white border rounded-2xl text-sm text-slate-500 text-center">
            Calculating...
          </div>
        {:else if previewNutrients}
          <div class="p-3 bg-white border rounded-2xl">
            <div class="text-xs text-slate-500 mb-1">Calculated for this quantity:</div>
            <div class="grid grid-cols-5 gap-2 text-center text-sm">
              <div><div class="font-semibold text-emerald-600">{previewNutrients.kcal.toFixed(0)}</div><div class="text-[10px]">kcal</div></div>
              <div><div class="font-semibold">{previewNutrients.protein.toFixed(1)}</div><div class="text-[10px]">protein</div></div>
              <div><div class="font-semibold">{previewNutrients.fat.toFixed(1)}</div><div class="text-[10px]">fat</div></div>
              <div><div class="font-semibold">{previewNutrients.carbs.toFixed(1)}</div><div class="text-[10px]">carbs</div></div>
              <div><div class="font-semibold">{previewNutrients.fiber.toFixed(1)}</div><div class="text-[10px]">fiber</div></div>
            </div>
          </div>
        {/if}
      </div>

      <button 
        type="button"
        onclick={logSelectedFood} 
        disabled={logging}
        class="mt-4 w-full py-3 bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-400 text-white rounded-2xl font-medium flex items-center justify-center gap-2"
      >
        {logging ? 'Logging...' : 'Log this amount'}
      </button>
    {/if}
  </div>
</Modal>

<!-- My Custom Foods Modal -->
<Modal
  open={myFoodsVisible}
  keepMounted={myFoodsMounted && !myFoodsVisible}
  onClose={dismissMyFoods}
  title="My Custom Foods"
>
  <div class="flex flex-col gap-4 max-h-[70vh] overflow-hidden">
    {#if customFoods.length > 0}
      <div class="shrink-0">
        <label for="my-foods-search" class="sr-only">Search My Foods</label>
        <div class="relative">
          <Search class="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
          <input
            id="my-foods-search"
            type="text"
            bind:value={myFoodsQuery}
            onkeydown={onMyFoodsSearchKeydown}
            placeholder="Search your foods"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            class="w-full border rounded-2xl pl-10 pr-10 py-2.5 text-sm"
          />
          <button
            type="button"
            aria-label="Clear search"
            tabindex={myFoodsQuery.length === 0 ? -1 : 0}
            aria-hidden={myFoodsQuery.length === 0}
            onclick={clearMyFoodsSearch}
            class="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100"
            class:invisible={myFoodsQuery.length === 0}
            class:pointer-events-none={myFoodsQuery.length === 0}
          >
            <X class="w-4 h-4" />
          </button>
        </div>
      </div>
    {/if}
    <div id="my-foods-list" class="space-y-4 overflow-auto min-h-0 flex-1">
    {#if customFoods.length === 0}
      <p class="text-slate-500 text-sm">You haven't saved any custom foods yet. Use "Manual entry" and then save it from there.</p>
    {:else if visibleCustomFoods.length === 0}
      <p class="text-slate-500 text-sm break-words" role="status">No foods match</p>
    {:else}
      {#each visibleCustomFoods as food (food.id)}
        <div class="border rounded-2xl p-3 min-w-0">
          <textarea
            use:fitFoodName={food.name}
            bind:value={food.name}
            rows="2"
            aria-label="Food name"
            class="w-full font-medium border border-slate-200 focus:border-emerald-400 rounded-xl px-3 py-2 mb-2 resize-none overflow-hidden break-words leading-snug min-h-16"
            onfocus={() => onFoodNameFocus(food.id)}
            onblur={() => onFoodNameBlur(food)}
          ></textarea>
          <div class="flex justify-between items-start gap-3 mb-2">
            <div class="text-[10px] text-slate-400 min-w-0 break-words">
              {#if food.basis_unit && food.basis_unit !== 'g'}
                Saved from a {food.basis_unit} label{food.density_g_per_ml ? `, ${food.density_g_per_ml} g/mL` : ', 1 g/mL'}. Nutrients below are per 100 g.
              {:else}
                Nutrients below are per 100 g.
              {/if}
            </div>
            <div class="flex gap-2 shrink-0">
              <button onclick={() => startLoggingFood(food)} 
                      class="text-xs px-3 py-1 bg-emerald-600 text-white rounded hover:bg-emerald-700">
                Log this food
              </button>
              <button type="button" onclick={() => requestDeleteCustomFood(food.id)} class="text-xs px-2 py-1 text-rose-600 hover:bg-rose-50 rounded">Delete</button>
            </div>
          </div>

          <!-- Editable base per-100g values -->
          <div class="grid grid-cols-5 gap-2 text-xs mb-3">
            <div>
              <div class="text-[10px] text-slate-500">kcal /100g</div>
              <input type="number" bind:value={food.kcal_per_100g} step="0.1" 
                     class="w-full border rounded px-1 py-0.5 font-mono text-sm"
                     onblur={() => updateCustomFood(food)} />
            </div>
            <div>
              <div class="text-[10px] text-slate-500">Protein</div>
              <input type="number" bind:value={food.protein_per_100g} step="0.1" 
                     class="w-full border rounded px-1 py-0.5 font-mono text-sm"
                     onblur={() => updateCustomFood(food)} />
            </div>
            <div>
              <div class="text-[10px] text-slate-500">Fat</div>
              <input type="number" bind:value={food.fat_per_100g} step="0.1" 
                     class="w-full border rounded px-1 py-0.5 font-mono text-sm"
                     onblur={() => updateCustomFood(food)} />
            </div>
            <div>
              <div class="text-[10px] text-slate-500">Carbs</div>
              <input type="number" bind:value={food.carbs_per_100g} step="0.1" 
                     class="w-full border rounded px-1 py-0.5 font-mono text-sm"
                     onblur={() => updateCustomFood(food)} />
            </div>
            <div>
              <div class="text-[10px] text-slate-500">Fiber</div>
              <input type="number" bind:value={food.fiber_per_100g} step="0.1" 
                     class="w-full border rounded px-1 py-0.5 font-mono text-sm"
                     onblur={() => updateCustomFood(food)} />
            </div>
          </div>

          <!-- Advanced logging UI -->
          {#if activeLogFoodId === food.id}
            <div class="mt-3 p-3 bg-amber-50 border border-amber-200 rounded-xl">
              <div class="text-sm font-medium mb-2 break-words whitespace-pre-wrap">Log {food.name}</div>

              <div class="flex gap-3 items-end mb-3 flex-wrap">
                <ServingFields bind:amount={logAmount} bind:unit={logUnit} showDensity={false} />
                <button type="button" onclick={() => afterEvent(() => { void confirmLogFromMyFoods(food); })} 
                        class="px-4 py-1.5 bg-emerald-600 text-white text-sm rounded-xl">
                  Log this
                </button>
                <button type="button" onclick={closeFoodLogPanel} class="px-3 py-1.5 text-sm">Cancel</button>
              </div>

              <div class="text-xs mb-2">
                <label class="flex items-center gap-2 mb-1">
                  <input type="checkbox" bind:checked={useNutrientOverride} />
                  <span>Override nutrients for this entry only</span>
                </label>

                {#if !useNutrientOverride}
                  <div class="text-slate-500">Scaled from the saved per-100g values. {logUnit === 'ml' || logUnit === 'fl oz' ? `Volume uses ${food.density_g_per_ml ?? 1} g/mL.` : ''}</div>
                {:else}
                  <div class="grid grid-cols-5 gap-1 text-[10px] mt-1">
                    <div><span class="text-slate-500">kcal</span><br>
                      <input type="number" bind:value={overrideNutrients.kcal} step="0.1" class="w-full border text-xs px-1 py-0.5 rounded" /></div>
                    <div><span class="text-slate-500">protein</span><br>
                      <input type="number" bind:value={overrideNutrients.protein} step="0.1" class="w-full border text-xs px-1 py-0.5 rounded" /></div>
                    <div><span class="text-slate-500">fat</span><br>
                      <input type="number" bind:value={overrideNutrients.fat} step="0.1" class="w-full border text-xs px-1 py-0.5 rounded" /></div>
                    <div><span class="text-slate-500">carbs</span><br>
                      <input type="number" bind:value={overrideNutrients.carbs} step="0.1" class="w-full border text-xs px-1 py-0.5 rounded" /></div>
                    <div><span class="text-slate-500">fiber</span><br>
                      <input type="number" bind:value={overrideNutrients.fiber} step="0.1" class="w-full border text-xs px-1 py-0.5 rounded" /></div>
                  </div>
                {/if}
              </div>
            </div>
          {:else}
            <div class="flex gap-2">
              <button onclick={() => startLoggingFood(food)} 
                      class="text-xs px-3 py-1 bg-amber-600 text-white rounded hover:bg-amber-700">
                Log with custom quantity + overrides
              </button>
              <button type="button" onclick={() => afterEvent(() => { void logFromCustomFood(food, 100, food.basis_unit || 'g'); })} 
                      class="text-xs px-3 py-1 bg-emerald-100 text-emerald-700 rounded hover:bg-emerald-200">
                Quick log 100 {food.basis_unit === 'ml' ? 'mL' : (food.basis_unit || 'g')}
              </button>
            </div>
          {/if}
        </div>
      {/each}
    {/if}

    <div class="pt-2 border-t">
      <button onclick={() => {
        saveCurrentAsCustomFood();
      }} class="text-sm px-4 py-2 border border-emerald-300 text-emerald-700 hover:bg-emerald-50 rounded-2xl">
        Save current manual entry as new Custom Food
      </button>
    </div>

    </div>
  </div>
</Modal>
