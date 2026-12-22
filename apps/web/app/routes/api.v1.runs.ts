import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { runsApi } from "../server/api/execution";
import { getServices } from "../server/context";

export const loader = ({ request, context }: LoaderFunctionArgs) => runsApi(request, getServices(context));
export const action = ({ request, context }: ActionFunctionArgs) => runsApi(request, getServices(context));
