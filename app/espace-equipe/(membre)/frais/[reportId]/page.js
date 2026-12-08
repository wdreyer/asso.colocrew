"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import ExpenseReportView from "@/src/components/expenses/ExpenseReportView";
import { EXPENSE_REPORTS_PATH } from "@/src/lib/expenseReports";

export default function TeamExpenseReportPage() {
  const { reportId } = useParams();
  const router = useRouter();
  return (
    <>
      <Link href={EXPENSE_REPORTS_PATH} className="mb-3 inline-block text-sm font-bold text-[#B8336A]">← Mes frais</Link>
      <ExpenseReportView key={reportId} url={"/api/frais/" + encodeURIComponent(reportId) + "?espace=equipe"} onDeleted={() => router.push(EXPENSE_REPORTS_PATH)} />
    </>
  );
}
