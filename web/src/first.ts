import type { Lang } from "./copy.ts";

/** The question that is already written for whoever comes for the first time. */
export const FIRST: Record<Lang, string> = {
  en: "My AI agent pays for each part of an answer as it arrives, instead of buying prepaid credits. In 3 short points, why is that safer?",
  es: "Mi agente de IA paga cada parte de una respuesta a medida que llega, en vez de comprar créditos prepago. En 3 puntos cortos, ¿por qué así arriesgo menos dinero?",
  pt: "Meu agente de IA paga cada parte de uma resposta conforme ela chega, em vez de comprar créditos pré-pagos. Em 3 pontos curtos, por que assim eu arrisco menos dinheiro?",
};

/** Blocks of the longest answer, until the visitor chooses another length. */
export const FIRST_BLOCKS = 4;
