# Neural networks: how they learn

A neural network is a stack of **layers** of numbers. Each layer takes inputs,
multiplies them by weights, adds a bias, and passes the result through an
activation function. Learning is the slow adjustment of those weights.

## The basic loop

- Pick an example (an image, a sentence, a row of data).
- Run it forward through the network and read the output.
- Measure how wrong the output was (the loss).
- Work backwards to find which weights were to blame (backpropagation).
- Nudge each weight a little against its blame, and repeat.

## A small example

| Part        | Job                              |
|-------------|----------------------------------|
| Weights     | The learned knobs of the network |
| Loss        | A single number: how wrong we are|
| Learning rate| How big each nudge is            |

> Tip: a learning rate that is too large makes the network wobble;
> one that is too small makes training crawl.

A tiny training snippet in Python (pseudocode):

```python
model = Network(layers=[64, 32, 10])
for batch in dataset:
    loss = model.train_step(batch, learning_rate=0.001)
    if loss < 0.01:
        break
```

In practice you run this loop for thousands of batches — the `learning_rate`
argument in the code above controls how bold each step is. See the
[backpropagation reference](https://example.org/bp) for the math.

---

That is the whole idea: guess, check, correct, repeat.
