import type { HomeResponse } from "../../shared/api";
import { useResource } from "./resource";

/** The rooms and plants, shared by every page that needs a room name or a room list. */
export const useHome = (): HomeResponse | undefined => useResource<HomeResponse>("/home").data;
