/** A question to the Genos page that waits for its answer, with a time limit. */
import { randomUUID } from "node:crypto";

export const createPageRequests = <Question, Answer extends { id: string }>(options: {
    /** False when no page can take the question. */
    send: (question: Question & { id: string }) => boolean;
    newId?: () => string;
}) => {
    const { send, newId = randomUUID } = options;
    const waiting = new Map<string, (answer: Answer | null) => void>();

    const settle = (id: string, answer: Answer | null) => {
        const resolve = waiting.get(id);
        waiting.delete(id);
        resolve?.(answer);
    };

    return {
        /** Null when no page took it, or none answered in time. */
        ask(question: Question, timeoutMs: number): Promise<Answer | null> {
            const id = newId();
            return new Promise((resolve) => {
                const timer = setTimeout(() => settle(id, null), timeoutMs);
                waiting.set(id, (answer) => {
                    clearTimeout(timer);
                    resolve(answer);
                });
                if (!send({ ...question, id })) settle(id, null);
            });
        },

        /** The page's answer. One with an unknown id is ignored. */
        receive(answer: Answer): void {
            settle(answer.id, answer);
        },

        /** The page is gone; so are its answers. */
        lost(): void {
            for (const id of [...waiting.keys()]) settle(id, null);
        },
    };
};
