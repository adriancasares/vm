import type { ActionFunctionArgs } from "react-router";
import { notebookAccess } from "../server/api/notebook-access";
import { getServices } from "../server/context";

export const action = ({ request, context, params }: ActionFunctionArgs) =>
  notebookAccess(request, getServices(context), params.id!);
