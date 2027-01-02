import { publicUrl } from "./public_url.js";

// The public page of an event series, open while its "Public follow page" switch is on.
export const publicSeriesUrl = (id) => publicUrl(`/e/series/${id}`);
