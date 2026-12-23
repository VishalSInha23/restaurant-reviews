import { Autocomplete, FormHelperText, Stack, TextField } from '@mui/material';
import type { CityOption, CountryOption, LocationInput, StateOption } from '@restaurants/core';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { useCities, useCountries, useStates } from '../api/location';

// Which picker levels apply to the current selection. The country always applies. The
// dataset stops at some levels: a country with no states (Vatican City) has no state level,
// and a state with no cities (`FR/BRE`) has no city level, so the city level cannot apply
// when the state level does not. A list that has not arrived yet counts as applying, so a
// level is only disabled once it is known to be empty.
export interface LocationLevels {
  state: boolean;
  city: boolean;
}

export function applicableLevels(
  stateCount: number | undefined,
  cityCount: number | undefined,
): LocationLevels {
  const state = stateCount === undefined || stateCount > 0;
  return {
    state,
    city: state && (cityCount === undefined || cityCount > 0),
  };
}

// The human-readable names of a stored location (from a `LocationDto`). Used to label the
// current selection while its dataset options load, since the picker options come from a
// separate request. The state and city names are null when the stored place has no such
// level (a country without states, a state without cities).
export interface StoredLocationNames {
  country: string;
  state: string | null;
  city: string | null;
}

export interface LocationPickerProps {
  // The structured codes the form owns. Empty codes mean "nothing picked".
  value: LocationInput | null;
  // Called only when the selection is complete (as complete as the dataset allows), else
  // with null. `null` also means "cleared" or "in progress": the parent stores it until a
  // full location is picked.
  onChange: (value: LocationInput | null) => void;
  storedNames?: StoredLocationNames | null;
  error?: string;
  required?: boolean;
  disabled?: boolean;
}

function initialCountry(
  value: LocationInput | null,
  storedNames: StoredLocationNames | null,
): CountryOption | null {
  if (value === null || value.countryCode === '') {
    return null;
  }
  return { code: value.countryCode, name: storedNames?.country ?? '' };
}

function initialState(
  value: LocationInput | null,
  storedNames: StoredLocationNames | null,
): StateOption | null {
  if (value === null || value.stateCode === null || value.stateCode === '') {
    return null;
  }
  return { code: value.stateCode, name: storedNames?.state ?? '' };
}

function initialCity(
  value: LocationInput | null,
  storedNames: StoredLocationNames | null,
): CityOption | null {
  if (value === null || value.cityId === null || value.cityId <= 0) {
    return null;
  }
  return { id: value.cityId, name: storedNames?.city ?? '' };
}

// Two picked locations are the same when their identifiers match. `null` never equals a
// value; both `null` is the only equal pair involving null.
function sameLocation(a: LocationInput | null, b: LocationInput | null): boolean {
  if (a === null || b === null) {
    return a === b;
  }
  return a.countryCode === b.countryCode && a.stateCode === b.stateCode && a.cityId === b.cityId;
}

// Country -> state -> city pickers over the server's bundled dataset. Each level only
// becomes available once its parent is chosen. The selection starts from the initial
// `value` (plus the stored display names) and is only changed by picking: the parent is
// responsible for remounting the component when an external location changes, so the local
// state never drifts from what was saved.
export function LocationPicker({
  value,
  onChange,
  storedNames = null,
  error,
  required = false,
  disabled = false,
}: LocationPickerProps): ReactElement {
  const [country, setCountry] = useState<CountryOption | null>(() =>
    initialCountry(value, storedNames),
  );
  const [state, setState] = useState<StateOption | null>(() => initialState(value, storedNames));
  const [city, setCity] = useState<CityOption | null>(() => initialCity(value, storedNames));

  // The parent usually passes a fresh inline callback each render, so effects read it from a
  // ref instead of depending on its identity. `lastValue` mirrors the value the parent last
  // held, so an auto-completion never re-emits a selection that is already saved.
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const lastValueRef = useRef(value);
  lastValueRef.current = value;

  const countriesQuery = useCountries();
  const statesQuery = useStates(country?.code ?? null);
  const citiesQuery = useCities(country?.code ?? null, state?.code ?? null);

  // The dataset stops at some levels: a country may ship no states (Vatican City) and a
  // state may ship no cities (`FR/BRE`, `US/AE`). A loaded-but-empty option list means
  // there is nothing more to pick, so the selection completes at the level above. Each
  // level is resolved at most once per chosen parent (tracked in the ref) and only when it
  // differs from what the parent already holds, so opening a saved location is a no-op.
  const resolvedRef = useRef<string | null>(null);
  useEffect(() => {
    if (country === null || statesQuery.data === undefined || statesQuery.data.length > 0) {
      return;
    }
    const resolved: LocationInput = {
      countryCode: country.code,
      stateCode: null,
      cityId: null,
    };
    const key = `country:${country.code}`;
    if (resolvedRef.current === key || sameLocation(lastValueRef.current, resolved)) {
      return;
    }
    resolvedRef.current = key;
    onChangeRef.current(resolved);
  }, [country, statesQuery.data]);

  useEffect(() => {
    if (
      country === null ||
      state === null ||
      citiesQuery.data === undefined ||
      citiesQuery.data.length > 0
    ) {
      return;
    }
    const resolved: LocationInput = {
      countryCode: country.code,
      stateCode: state.code,
      cityId: null,
    };
    const key = `state:${country.code}/${state.code}`;
    if (resolvedRef.current === key || sameLocation(lastValueRef.current, resolved)) {
      return;
    }
    resolvedRef.current = key;
    onChangeRef.current(resolved);
  }, [country, state, citiesQuery.data]);

  // Prefer the real option once its list has loaded; the initial phantom (built from the
  // stored names) only exists to label the selection before the request returns.
  const countryOption =
    countriesQuery.data?.find((option) => option.code === country?.code) ?? country;
  const stateOption =
    country !== null
      ? (statesQuery.data?.find((option) => option.code === state?.code) ?? state)
      : null;
  const cityOption =
    state !== null ? (citiesQuery.data?.find((option) => option.id === city?.id) ?? city) : null;

  // Which levels the dataset actually has for the current selection. A level that does not
  // apply is disabled, drops its required marker and shows "Not applicable".
  const levels = applicableLevels(statesQuery.data?.length, citiesQuery.data?.length);

  const handleCountry = (option: CountryOption | null): void => {
    // A new country restarts the dataset walk, so a level resolved for the previous country
    // (a country without states) is resolved again if that country is picked once more.
    resolvedRef.current = null;
    setCountry(option);
    setState(null);
    setCity(null);
    // A country alone never completes the location; the effect above finishes it if the
    // country has no states.
    onChange(null);
  };

  const handleState = (option: StateOption | null): void => {
    // Same as a country change: the resolved state level must be reachable again.
    resolvedRef.current = null;
    setState(option);
    setCity(null);
    onChange(null);
  };

  const handleCity = (option: CityOption | null): void => {
    setCity(option);
    if (country !== null && state !== null && option !== null) {
      onChange({
        countryCode: country.code,
        stateCode: state.code,
        cityId: option.id,
      });
    } else {
      onChange(null);
    }
  };

  return (
    <div>
      <Stack spacing={2}>
        <Autocomplete<CountryOption, false, false, false>
          size="small"
          options={countriesQuery.data ?? []}
          loading={countriesQuery.isLoading}
          value={countryOption}
          onChange={(_, option) => handleCountry(option)}
          getOptionLabel={(option) => option.name}
          isOptionEqualToValue={(option, selected) => option.code === selected.code}
          noOptionsText="Not applicable"
          disabled={disabled}
          renderInput={(params) => (
            <TextField
              {...params}
              label="Country"
              required={required}
              error={error !== undefined}
            />
          )}
        />
        <Autocomplete<StateOption, false, false, false>
          size="small"
          options={statesQuery.data ?? []}
          loading={statesQuery.isLoading}
          value={stateOption}
          onChange={(_, option) => handleState(option)}
          getOptionLabel={(option) => option.name}
          isOptionEqualToValue={(option, selected) => option.code === selected.code}
          noOptionsText="Not applicable"
          disabled={disabled || country === null || !levels.state}
          renderInput={(params) => (
            <TextField
              {...params}
              label="State"
              required={required && levels.state}
              error={error !== undefined}
              placeholder={levels.state ? undefined : 'Not applicable'}
              slotProps={{
                ...params.slotProps,
                // MUI only shows the placeholder once the label floats, so an inapplicable
                // level must shrink the label for "Not applicable" to be visible. When the
                // level applies, let MUI decide (based on the value) whether to float it.
                inputLabel: {
                  ...params.slotProps.inputLabel,
                  shrink: levels.state ? undefined : true,
                },
              }}
            />
          )}
        />
        <Autocomplete<CityOption, false, false, false>
          size="small"
          options={citiesQuery.data ?? []}
          loading={citiesQuery.isLoading}
          value={cityOption}
          onChange={(_, option) => handleCity(option)}
          getOptionLabel={(option) => option.name}
          isOptionEqualToValue={(option, selected) => option.id === selected.id}
          noOptionsText="Not applicable"
          disabled={disabled || country === null || state === null || !levels.city}
          renderInput={(params) => (
            <TextField
              {...params}
              label="City"
              required={required && levels.city}
              error={error !== undefined}
              placeholder={levels.city ? undefined : 'Not applicable'}
              slotProps={{
                ...params.slotProps,
                // Same as the state level: shrink the label so "Not applicable" is visible,
                // otherwise let MUI decide based on the value.
                inputLabel: {
                  ...params.slotProps.inputLabel,
                  shrink: levels.city ? undefined : true,
                },
              }}
            />
          )}
        />
      </Stack>
      {error !== undefined && <FormHelperText error>{error}</FormHelperText>}
    </div>
  );
}
