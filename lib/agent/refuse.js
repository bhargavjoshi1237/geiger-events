import { ApiError } from "../staff_access/errors.js";

// Something the assistant can fix itself. It reads the message, so say what is allowed.
export const refuse = (message) => new ApiError("invalid_input", 400, message);
