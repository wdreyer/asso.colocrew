import { FaWhatsapp } from "react-icons/fa";

export const WHATSAPP_NUMBER = "07 43 58 95 92";
const internationalNumber = "33" + WHATSAPP_NUMBER.replaceAll(" ", "").slice(1);
const message = "Bonjour ColoCrew, j’ai une question sur vos séjours.";
const chatUrl = "https://wa.me/" + internationalNumber + "?text=" + encodeURIComponent(message);

export default function WhatsAppLink({ children = "WhatsApp", className }) {
  return (
    <a href={chatUrl} target="_blank" rel="noopener noreferrer" className={className}>
      <FaWhatsapp size={20} className="shrink-0" aria-hidden="true" />
      {children}
    </a>
  );
}
