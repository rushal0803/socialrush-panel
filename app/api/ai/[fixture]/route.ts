import "server-only";
import {createSecureFixtureRouter} from "@/lib/ai/secure-fixture-router.mjs";
import {secureFixtureCall} from "@/lib/ai/secure-fixture-transport.mjs";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const handle=createSecureFixtureRouter({call:secureFixtureCall});
type Context={params:Promise<{fixture:string}>};
export async function GET(request:Request,{params}:Context){return handle(request,(await params).fixture);}
export async function POST(request:Request,{params}:Context){return handle(request,(await params).fixture);}
