import "server-only";
import {createSecureFixtureRouter} from "@/lib/ai/secure-fixture-router.mjs";
import {secureFixtureCall} from "@/lib/ai/secure-fixture-transport.mjs";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const handle=createSecureFixtureRouter({call:secureFixtureCall});
export async function GET(request:Request){return handle(request,"generate");}
export async function POST(request:Request){return handle(request,"generate");}
