"""MiniFASNet architectures for SmartFace passive anti-spoofing.

Adapted from Minivision AI's Silent-Face-Anti-Spoofing project, licensed
under Apache License 2.0:
https://github.com/minivision-ai/Silent-Face-Anti-Spoofing
"""

from __future__ import annotations

import torch
import torch.nn.functional as F
from torch.nn import (
    AdaptiveAvgPool2d,
    BatchNorm1d,
    BatchNorm2d,
    Conv2d,
    Linear,
    Module,
    PReLU,
    ReLU,
    Sequential,
    Sigmoid,
)


class L2Norm(Module):
    def forward(self, value):
        return F.normalize(value)


class Flatten(Module):
    def forward(self, value):
        return value.view(value.size(0), -1)


class ConvBlock(Module):
    def __init__(
        self,
        in_channels,
        out_channels,
        kernel=(1, 1),
        stride=(1, 1),
        padding=(0, 0),
        groups=1,
    ):
        super().__init__()
        self.conv = Conv2d(
            in_channels,
            out_channels,
            kernel_size=kernel,
            groups=groups,
            stride=stride,
            padding=padding,
            bias=False,
        )
        self.bn = BatchNorm2d(out_channels)
        self.prelu = PReLU(out_channels)

    def forward(self, value):
        return self.prelu(self.bn(self.conv(value)))


class LinearBlock(Module):
    def __init__(
        self,
        in_channels,
        out_channels,
        kernel=(1, 1),
        stride=(1, 1),
        padding=(0, 0),
        groups=1,
    ):
        super().__init__()
        self.conv = Conv2d(
            in_channels,
            out_channels=out_channels,
            kernel_size=kernel,
            groups=groups,
            stride=stride,
            padding=padding,
            bias=False,
        )
        self.bn = BatchNorm2d(out_channels)

    def forward(self, value):
        return self.bn(self.conv(value))


class DepthWise(Module):
    def __init__(
        self,
        first,
        second,
        third,
        residual=False,
        kernel=(3, 3),
        stride=(2, 2),
        padding=(1, 1),
        groups=1,
    ):
        super().__init__()
        first_in, first_out = first
        second_in, second_out = second
        third_in, third_out = third
        self.conv = ConvBlock(first_in, first_out)
        self.conv_dw = ConvBlock(
            second_in,
            second_out,
            groups=second_in,
            kernel=kernel,
            padding=padding,
            stride=stride,
        )
        self.project = LinearBlock(third_in, third_out)
        self.residual = residual

    def forward(self, value):
        shortcut = value
        value = self.project(self.conv_dw(self.conv(value)))
        return shortcut + value if self.residual else value


class SEModule(Module):
    def __init__(self, channels, reduction):
        super().__init__()
        self.avg_pool = AdaptiveAvgPool2d(1)
        self.fc1 = Conv2d(
            channels,
            channels // reduction,
            kernel_size=1,
            padding=0,
            bias=False,
        )
        self.bn1 = BatchNorm2d(channels // reduction)
        self.relu = ReLU(inplace=True)
        self.fc2 = Conv2d(
            channels // reduction,
            channels,
            kernel_size=1,
            padding=0,
            bias=False,
        )
        self.bn2 = BatchNorm2d(channels)
        self.sigmoid = Sigmoid()

    def forward(self, value):
        original = value
        value = self.avg_pool(value)
        value = self.relu(self.bn1(self.fc1(value)))
        value = self.sigmoid(self.bn2(self.fc2(value)))
        return original * value


class DepthWiseSE(DepthWise):
    def __init__(self, *args, se_reduction=4, **kwargs):
        """Create the SE block expected by the official V1SE checkpoint.

        The supplied 4_0_0_80x80_MiniFASNetV1SE.pth checkpoint uses a
        reduction ratio of 4. For example, a 64-channel layer has 16 SE
        channels and a 128-channel layer has 32 SE channels.
        """
        super().__init__(*args, **kwargs)
        third_out = args[2][1]
        self.se_module = SEModule(third_out, se_reduction)

    def forward(self, value):
        shortcut = value
        value = self.project(self.conv_dw(self.conv(value)))
        if self.residual:
            value = self.se_module(value)
            return shortcut + value
        return value


class Residual(Module):
    def __init__(self, first, second, third, blocks, groups):
        super().__init__()
        self.model = Sequential(
            *[
                DepthWise(
                    first[index],
                    second[index],
                    third[index],
                    residual=True,
                    groups=groups,
                    stride=(1, 1),
                )
                for index in range(blocks)
            ]
        )

    def forward(self, value):
        return self.model(value)


class ResidualSE(Module):
    def __init__(self, first, second, third, blocks, groups):
        super().__init__()
        modules = []
        for index in range(blocks):
            layer = DepthWiseSE if index == blocks - 1 else DepthWise
            modules.append(
                layer(
                    first[index],
                    second[index],
                    third[index],
                    residual=True,
                    groups=groups,
                    stride=(1, 1),
                )
            )
        self.model = Sequential(*modules)

    def forward(self, value):
        return self.model(value)


KEEP = {
    "1.8M": [
        32, 32, 103, 103, 64, 13, 13, 64, 26, 26, 64, 13, 13, 64, 52,
        52, 64, 231, 231, 128, 154, 154, 128, 52, 52, 128, 26, 26, 128,
        52, 52, 128, 26, 26, 128, 26, 26, 128, 308, 308, 128, 26, 26,
        128, 26, 26, 128, 512, 512,
    ],
    "1.8M_": [
        32, 32, 103, 103, 64, 13, 13, 64, 13, 13, 64, 13, 13, 64, 13,
        13, 64, 231, 231, 128, 231, 231, 128, 52, 52, 128, 26, 26, 128,
        77, 77, 128, 26, 26, 128, 26, 26, 128, 308, 308, 128, 26, 26,
        128, 26, 26, 128, 512, 512,
    ],
}


class MiniFASNet(Module):
    def __init__(
        self,
        keep,
        embedding_size=128,
        conv6_kernel=(5, 5),
        drop_probability=0.2,
        num_classes=3,
        image_channels=3,
        use_se=False,
    ):
        super().__init__()
        self.embedding_size = embedding_size
        self.conv1 = ConvBlock(
            image_channels,
            keep[0],
            kernel=(3, 3),
            stride=(2, 2),
            padding=(1, 1),
        )
        self.conv2_dw = ConvBlock(
            keep[0],
            keep[1],
            kernel=(3, 3),
            stride=(1, 1),
            padding=(1, 1),
            groups=keep[1],
        )
        self.conv_23 = DepthWise(
            (keep[1], keep[2]),
            (keep[2], keep[3]),
            (keep[3], keep[4]),
            groups=keep[3],
        )

        residual_class = ResidualSE if use_se else Residual
        self.conv_3 = residual_class(
            [
                (keep[4], keep[5]),
                (keep[7], keep[8]),
                (keep[10], keep[11]),
                (keep[13], keep[14]),
            ],
            [
                (keep[5], keep[6]),
                (keep[8], keep[9]),
                (keep[11], keep[12]),
                (keep[14], keep[15]),
            ],
            [
                (keep[6], keep[7]),
                (keep[9], keep[10]),
                (keep[12], keep[13]),
                (keep[15], keep[16]),
            ],
            4,
            keep[4],
        )
        self.conv_34 = DepthWise(
            (keep[16], keep[17]),
            (keep[17], keep[18]),
            (keep[18], keep[19]),
            groups=keep[19],
        )
        self.conv_4 = residual_class(
            [
                (keep[19], keep[20]),
                (keep[22], keep[23]),
                (keep[25], keep[26]),
                (keep[28], keep[29]),
                (keep[31], keep[32]),
                (keep[34], keep[35]),
            ],
            [
                (keep[20], keep[21]),
                (keep[23], keep[24]),
                (keep[26], keep[27]),
                (keep[29], keep[30]),
                (keep[32], keep[33]),
                (keep[35], keep[36]),
            ],
            [
                (keep[21], keep[22]),
                (keep[24], keep[25]),
                (keep[27], keep[28]),
                (keep[30], keep[31]),
                (keep[33], keep[34]),
                (keep[36], keep[37]),
            ],
            6,
            keep[19],
        )
        self.conv_45 = DepthWise(
            (keep[37], keep[38]),
            (keep[38], keep[39]),
            (keep[39], keep[40]),
            groups=keep[40],
        )
        self.conv_5 = residual_class(
            [
                (keep[40], keep[41]),
                (keep[43], keep[44]),
            ],
            [
                (keep[41], keep[42]),
                (keep[44], keep[45]),
            ],
            [
                (keep[42], keep[43]),
                (keep[45], keep[46]),
            ],
            2,
            keep[40],
        )
        self.conv_6_sep = ConvBlock(keep[46], keep[47])
        self.conv_6_dw = LinearBlock(
            keep[47],
            keep[48],
            groups=keep[48],
            kernel=conv6_kernel,
        )
        self.flatten = Flatten()
        self.linear = Linear(512, embedding_size, bias=False)
        self.bn = BatchNorm1d(embedding_size)
        self.drop = torch.nn.Dropout(p=drop_probability)
        self.prob = Linear(embedding_size, num_classes, bias=False)

    def forward(self, value):
        value = self.conv1(value)
        value = self.conv2_dw(value)
        value = self.conv_23(value)
        value = self.conv_3(value)
        value = self.conv_34(value)
        value = self.conv_4(value)
        value = self.conv_45(value)
        value = self.conv_5(value)
        value = self.conv_6_sep(value)
        value = self.conv_6_dw(value)
        value = self.flatten(value)
        if self.embedding_size != 512:
            value = self.linear(value)
        value = self.bn(value)
        value = self.drop(value)
        return self.prob(value)


def MiniFASNetV2(conv6_kernel=(5, 5)):
    return MiniFASNet(
        KEEP["1.8M_"],
        conv6_kernel=conv6_kernel,
    )


def MiniFASNetV1SE(conv6_kernel=(5, 5)):
    return MiniFASNet(
        KEEP["1.8M"],
        conv6_kernel=conv6_kernel,
        drop_probability=0.75,
        use_se=True,
    )
