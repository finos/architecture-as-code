export class Problem extends Error {
    constructor(readonly status: number, readonly title: string) {
        super(title);
    }
}
