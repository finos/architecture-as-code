```mermaid
sequenceDiagram
    par
    Payment Service ->> Fraud Service: Request a fraud score
    and
    Payment Service ->> Ledger Service: Record the pending payment
    end
    Payment Service ->> Ledger Service: Mark the payment as complete
```
