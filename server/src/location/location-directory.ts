import type {
  CityOption,
  CountryOption,
  LocationDto,
  LocationInput,
  StateOption,
} from '@restaurants/core';

// The offline countries/states/cities dataset behind the location picker. It lives behind
// this interface so the module and its tests can inject a stub instead of loading the real
// data, and so services never import the dataset package directly.
export interface LocationDirectory {
  // Every country the picker can offer, ordered as the dataset returns them.
  countries(): Promise<CountryOption[]>;
  // States of a country. Null when the country code names no country; an empty array when
  // the country exists but ships no states (e.g. Vatican City).
  states(countryCode: string): Promise<StateOption[] | null>;
  // Cities of a state. Null when the country or state code names nothing; an empty array
  // when the state exists but ships no cities.
  cities(countryCode: string, stateCode: string): Promise<CityOption[] | null>;
  // Resolves a picked location to the names and coordinates the server stores. A null state
  // or city selects the level above (the picker sends those for places the dataset stops
  // at). Coordinates fall back up the levels, since some states carry no latitude or
  // longitude. Throws a 400 naming the first bad field (`countryCode`, `stateCode` or
  // `cityId`).
  resolve(input: LocationInput): Promise<LocationDto>;
}
