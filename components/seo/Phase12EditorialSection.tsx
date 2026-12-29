import Link from "next/link";
import { getPhase12Editorial } from "@/lib/seo/phase12-editorial";

export default function Phase12EditorialSection({ path }: { path: string }) {
  const content = getPhase12Editorial(path);
  if (!content) return null;
  return (
    <section data-phase12-editorial={path} className="mx-auto my-8 max-w-5xl rounded-3xl border border-slate-200 bg-[#101620] px-5 py-7 text-white sm:px-8">
      <h2 className="text-xl font-extrabold tracking-tight sm:text-2xl">{content.title}</h2>
      <p className="mt-3 text-sm leading-7 text-slate-200">{content.guidance}</p>
      <p className="mt-3 text-sm leading-7 text-slate-200">{content.example}</p>
      <ul className="mt-4 flex flex-col gap-3 text-sm font-semibold text-orange-200">
        {content.links.map(({ href, label }) => (
          <li key={href}><Link className="underline decoration-orange-300/70 underline-offset-4 hover:text-white focus-visible:outline focus-visible:outline-2" href={href} prefetch={false}>{label}</Link></li>
        ))}
      </ul>
    </section>
  );
}
