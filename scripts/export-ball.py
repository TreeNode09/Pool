"""Export BallNet (models/ball.pt) to public/models/snooker.onnx.

The class is copied from the training project so this repo can export
without importing pool_python. Input is float32 NCHW BGR in [0, 1],
shape [N, 3, 32, 32]. Output is logits [N, 8, 32, 32]; sigmoid is applied
outside the network.
"""

import warnings
from pathlib import Path

import torch
from torch import nn

CLASSES = ("r", "y", "g", "c", "b", "p", "k", "w")
PATCH = 32

ROOT = Path(__file__).resolve().parents[1]
WEIGHTS = ROOT / "models" / "ball.pt"
OUTPUT = ROOT / "public" / "models" / "snooker.onnx"


class _Block(nn.Module):

    def __init__(self, in_channels: int, out_channels: int):

        super().__init__()
        self.net = nn.Sequential(
            nn.Conv2d(in_channels, out_channels, 3, padding=1, bias=False),
            nn.BatchNorm2d(out_channels),
            nn.ReLU(inplace=True),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:

        return self.net(x)


class BallNet(nn.Module):
    """32×32 BGR window in, 8 same-size class heatmaps out (logits)."""

    def __init__(self):

        super().__init__()
        self.enc1 = _Block(3, 16)
        self.enc2 = _Block(16, 32)
        self.enc3 = nn.Sequential(_Block(32, 64), _Block(64, 64))
        self.pool = nn.MaxPool2d(2)
        self.up2 = nn.ConvTranspose2d(64, 32, 2, stride=2)
        self.dec2 = _Block(64, 32)
        self.up1 = nn.ConvTranspose2d(32, 16, 2, stride=2)
        self.dec1 = _Block(32, 16)
        self.head = nn.Conv2d(16, len(CLASSES), 1)
        nn.init.constant_(self.head.bias, -4.0)

    def forward(self, x: torch.Tensor) -> torch.Tensor:

        skip1 = self.enc1(x)
        skip2 = self.enc2(self.pool(skip1))
        bottom = self.enc3(self.pool(skip2))
        merged2 = self.dec2(torch.cat([self.up2(bottom), skip2], dim=1))
        merged1 = self.dec1(torch.cat([self.up1(merged2), skip1], dim=1))
        return self.head(merged1)


def _load() -> BallNet:

    checkpoint = torch.load(WEIGHTS, map_location="cpu", weights_only=True)
    classes = tuple(checkpoint["classes"])
    if classes != CLASSES:
        raise SystemExit(f"unexpected classes in {WEIGHTS}: {classes}")
    model = BallNet()
    model.load_state_dict(checkpoint["model"])
    model.eval()
    return model


def _export(model: BallNet) -> None:

    dummy = torch.zeros(1, 3, PATCH, PATCH, dtype=torch.float32)
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    # Opset 17 via the TorchScript exporter. BatchNorm folds into Conv, so the
    # file is Conv, ConvTranspose, Relu, MaxPool, and Concat (IR version 8).
    with warnings.catch_warnings():
        warnings.filterwarnings(
            "ignore",
            message="You are using the legacy TorchScript-based ONNX export",
            category=DeprecationWarning,
        )
        torch.onnx.export(
            model,
            dummy,
            OUTPUT,
            input_names=["input"],
            output_names=["logits"],
            dynamic_axes={"input": {0: "batch"}, "logits": {0: "batch"}},
            opset_version=17,
            dynamo=False,
            external_data=False,
        )


def _check(model: BallNet) -> None:

    if not OUTPUT.is_file():
        raise SystemExit(f"missing {OUTPUT}")
    import onnxruntime as ort

    session = ort.InferenceSession(str(OUTPUT), providers=["CPUExecutionProvider"])
    inputs = session.get_inputs()
    outputs = session.get_outputs()
    if len(inputs) != 1 or len(outputs) != 1:
        raise SystemExit(f"expected 1 input and 1 output, got {len(inputs)} / {len(outputs)}")
    print(f"file: {OUTPUT} ({OUTPUT.stat().st_size} bytes)")
    for item in inputs:
        print(f"input: {item.name} {item.type} {item.shape}")
    for item in outputs:
        print(f"output: {item.name} {item.type} {item.shape}")

    sample = torch.rand(2, 3, PATCH, PATCH)
    with torch.no_grad():
        expected = model(sample).numpy()
    got = session.run(None, {inputs[0].name: sample.numpy()})[0]
    if got.shape != expected.shape:
        raise SystemExit(f"shape mismatch: onnx {got.shape} vs pytorch {expected.shape}")
    drift = float(abs(expected - got).max())
    print(f"max abs diff vs pytorch (batch 2): {drift:.3e}")
    if drift > 1e-4:
        raise SystemExit("onnx output does not match pytorch")


def main() -> None:

    model = _load()
    with torch.no_grad():
        probe = model(torch.zeros(1, 3, PATCH, PATCH))
    if tuple(probe.shape) != (1, len(CLASSES), PATCH, PATCH):
        raise SystemExit(f"unexpected pytorch output shape: {tuple(probe.shape)}")
    _export(model)
    _check(model)


if __name__ == "__main__":
    main()
