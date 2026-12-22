import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { workersApi } from "../server/api/execution";
import { getServices } from "../server/context";

export const loader = ({ request, context }: LoaderFunctionArgs) => workersApi(request, getServices(context));
export const action = ({ request, context }: ActionFunctionArgs) => workersApi(request, getServices(context));
