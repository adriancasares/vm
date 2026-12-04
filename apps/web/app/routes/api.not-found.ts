import { errorResponse } from "../server/http";

const notFound = () => errorResponse(404, "not_found", "No such API route");
export const loader = notFound;
export const action = notFound;
