"use client";

import { MessageView } from "@/views/MessageView";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return <MessageView title="Səhifə açılmadı" text="Yenidən cəhd edin və ya ana səhifəyə qayıdın." retry={reset} />;
}
