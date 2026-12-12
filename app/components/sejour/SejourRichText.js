import { Fragment } from "react";
import { parseInline, parseSejourText } from "@/src/lib/sejourRichText";

function Inline({ text, parts }) {
  const items = parts || parseInline(text);
  return items.map((part, index) => {
    if (part.type === "strong") {
      return (
        <strong key={index} className="font-semibold text-[#24173d]">
          <Inline parts={part.children} />
        </strong>
      );
    }
    if (part.type === "link") {
      const external = /^https?:/i.test(part.href);
      return (
        <a
          key={index}
          href={part.href}
          {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
          className="font-semibold text-[#9c2a59] underline decoration-[#9c2a59]/30 underline-offset-2 hover:decoration-[#9c2a59]"
        >
          {part.text}
        </a>
      );
    }
    return <Fragment key={index}>{part.text}</Fragment>;
  });
}

export default function SejourRichText({ text, className = "" }) {
  const blocks = parseSejourText(text);
  if (!blocks.length) return null;

  return (
    <div className={`space-y-4 text-[16px] leading-relaxed text-[#4f4567] md:text-[17px] ${className}`}>
      {blocks.map((block, index) => {
        if (block.type === "lead") {
          return (
            <p key={index} className="text-[18px] font-semibold leading-snug text-[#24173d] md:text-[20px]">
              <span className="mr-2" aria-hidden="true">{block.emoji}</span>
              <Inline text={block.text} />
            </p>
          );
        }
        if (block.type === "list") {
          return (
            <ul key={index} className="space-y-2.5">
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex} className="flex gap-3">
                  {item.marker ? (
                    <span className="w-6 shrink-0 text-center" aria-hidden="true">{item.marker}</span>
                  ) : (
                    <span className="mt-[0.62em] h-2 w-2 shrink-0 rounded-full bg-[#C8365A]" aria-hidden="true" />
                  )}
                  <span className="min-w-0">
                    <Inline text={item.text} />
                  </span>
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={index}>
            <Inline text={block.text} />
          </p>
        );
      })}
    </div>
  );
}
