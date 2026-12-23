import type { CityOption, CountryOption, StateOption } from '@restaurants/core';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { apiFetch } from './client';
import { queryKeys } from './query-client';

// The offline countries/states/cities dataset behind the location picker. Each level is a
// separate query, enabled only once its parent is chosen, and cached forever: the dataset is
// bundled with the server and never changes at runtime.

export function useCountries(): UseQueryResult<CountryOption[], Error> {
  return useQuery({
    queryKey: queryKeys.locationCountries,
    queryFn: ({ signal }) => apiFetch<CountryOption[]>('/locations/countries', { signal }),
    staleTime: Infinity,
  });
}

export function useStates(countryCode: string | null): UseQueryResult<StateOption[], Error> {
  return useQuery({
    queryKey: queryKeys.locationStates(countryCode),
    queryFn: ({ signal }) =>
      apiFetch<StateOption[]>(
        `/locations/countries/${encodeURIComponent(countryCode ?? '')}/states`,
        { signal },
      ),
    enabled: countryCode !== null,
    staleTime: Infinity,
  });
}

export function useCities(
  countryCode: string | null,
  stateCode: string | null,
): UseQueryResult<CityOption[], Error> {
  return useQuery({
    queryKey: queryKeys.locationCities(countryCode, stateCode),
    queryFn: ({ signal }) =>
      apiFetch<CityOption[]>(
        `/locations/countries/${encodeURIComponent(countryCode ?? '')}/states/${encodeURIComponent(stateCode ?? '')}/cities`,
        { signal },
      ),
    enabled: countryCode !== null && stateCode !== null,
    staleTime: Infinity,
  });
}
