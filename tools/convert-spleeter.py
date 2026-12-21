#!/usr/bin/env python3
"""Convert Deezer's Spleeter checkpoints (MIT) into the small ONNX files K.O. Sample Forge ships.

You only need this if you want to rebuild app/models/ from the original weights.
    pip install tensorflow-cpu onnx onnxruntime numpy
    download 2stems.tar.gz / 4stems.tar.gz from
      https://github.com/deezer/spleeter/releases/tag/v1.4.0   and unpack each one
    python3 tools/convert-spleeter.py <2stems folder> <4stems folder> app/models

Each stem is one U-Net (Spleeter's unet.unet): magnitude spectrogram in, stem magnitude out.
Weights are stored as 8-bit integers with one scale per 5×5 kernel, then expanded back to
32-bit floats when the model loads, so the download is under a third of the size and the maths runs
in full floating point. --check compares every converted network with the original TensorFlow one.
"""
import os, sys, json, hashlib
os.environ['TF_CPP_MIN_LOG_LEVEL'] = '3'
import numpy as np, onnx
from onnx import helper as H, numpy_helper as N, TensorProto as T
import tensorflow as tf

STEMS = {'2stems': ['vocals', 'accompaniment'], '4stems': ['vocals', 'drums', 'bass', 'other']}


def variables(folder):
    r = tf.train.load_checkpoint(os.path.join(folder, 'model'))
    return {k: r.get_tensor(k) for k in r.get_variable_to_shape_map() if 'Adam' not in k and 'power' not in k}


def layer(v, kind, index):
    base = kind if index == 0 else f'{kind}_{index}'
    return {k.split('/')[-1]: v[k] for k in v if '/' in k and k.split('/')[-2] == base}


def build(v, idx, activation, quant=True):
    """idx: which U-Net in the checkpoint. Layers are numbered in the order Keras created them:
    7 conv2d, 6 conv2d_transpose and 12 batch_normalization per stem."""
    nodes, inits = [], []
    def const(name, arr):
        arr = arr.astype(np.float32)
        if not quant or arr.size < 4096:
            inits.append(N.from_array(arr, name)); return name
        # one scale per 5×5 kernel: far closer than one scale per channel
        scale = np.maximum(np.abs(arr).max(axis=(2, 3), keepdims=True), 1e-9) / 127
        inits.append(N.from_array(np.clip(np.round(arr / scale), -127, 127).astype(np.int8), name + '_q'))
        inits.append(N.from_array(scale.astype(np.float32), name + '_s'))
        nodes.append(H.make_node('Cast', [name + '_q'], [name + '_f'], to=T.FLOAT))
        nodes.append(H.make_node('Mul', [name + '_f', name + '_s'], [name]))
        return name
    def act(x, out, deconv):
        if activation == 'ELU': nodes.append(H.make_node('Elu', [x], [out], alpha=1.0))
        elif deconv: nodes.append(H.make_node('Relu', [x], [out]))
        else: nodes.append(H.make_node('LeakyRelu', [x], [out], alpha=0.2))
        return out
    def bn(x, out, i):
        p = layer(v, 'batch_normalization', idx * 12 + i)
        for k in ('gamma', 'beta', 'moving_mean', 'moving_variance'): inits.append(N.from_array(p[k].astype(np.float32), f'bn{i}_{k}'))
        nodes.append(H.make_node('BatchNormalization', [x] + [f'bn{i}_{k}' for k in ('gamma', 'beta', 'moving_mean', 'moving_variance')], [out], epsilon=1e-3))
        return out
    x, skips = 'mag', []
    for i in range(6):
        p = layer(v, 'conv2d', idx * 7 + i)
        w = const(f'c{i}_w', p['kernel'].transpose(3, 2, 0, 1)); inits.append(N.from_array(p['bias'], f'c{i}_b'))
        nodes.append(H.make_node('Conv', [x, w, f'c{i}_b'], [f'conv{i}'], kernel_shape=[5, 5], strides=[2, 2], pads=[1, 1, 2, 2]))
        skips.append(f'conv{i}')
        if i < 5: x = act(bn(f'conv{i}', f'cbn{i}', i), f'cact{i}', False)
    x = 'conv5'
    for i in range(6):
        p = layer(v, 'conv2d_transpose', idx * 6 + i)
        w = const(f'd{i}_w', p['kernel'].transpose(3, 2, 0, 1)); inits.append(N.from_array(p['bias'], f'd{i}_b'))
        nodes.append(H.make_node('ConvTranspose', [x, w, f'd{i}_b'], [f'up{i}'], kernel_shape=[5, 5], strides=[2, 2], pads=[1, 1, 2, 2]))
        x = bn(act(f'up{i}', f'dact{i}', True), f'dbn{i}', 6 + i)
        if i < 5:
            nodes.append(H.make_node('Concat', [skips[4 - i], x], [f'm{i}'], axis=1)); x = f'm{i}'
    p = layer(v, 'conv2d', idx * 7 + 6)
    w = const('o_w', p['kernel'].transpose(3, 2, 0, 1)); inits.append(N.from_array(p['bias'], 'o_b'))
    nodes += [H.make_node('Conv', [x, w, 'o_b'], ['ol'], kernel_shape=[4, 4], dilations=[2, 2], pads=[3, 3, 3, 3]),
              H.make_node('Sigmoid', ['ol'], ['os']), H.make_node('Mul', ['os', 'mag'], ['est'])]
    shape = [1, 2, 512, 1024]
    g = H.make_graph(nodes, 'spleeter-unet', [H.make_tensor_value_info('mag', T.FLOAT, shape)], [H.make_tensor_value_info('est', T.FLOAT, shape)], inits)
    m = H.make_model(g, opset_imports=[H.make_opsetid('', 13)], producer_name='nola-drift-ko-sample-forge', doc_string='Spleeter U-Net, Copyright (c) 2019-present Deezer SA, MIT License')
    m.ir_version = 8
    onnx.checker.check_model(m)
    return m


def check(folder, models, x):
    """Run the original TensorFlow graph's own layers on the same input and compare."""
    import onnxruntime as ort
    tf1 = tf.compat.v1; tf1.disable_eager_execution(); tf1.reset_default_graph()
    saver = tf1.train.import_meta_graph(os.path.join(folder, 'model.meta'), clear_devices=True)
    g = tf1.get_default_graph()
    names = [f'{stem}_spectrogram/mul' for stem in models]   # sigmoid mask × input: the end of each U-Net
    with tf1.Session() as s:
        saver.restore(s, os.path.join(folder, 'model'))
        for name, (stem, m) in zip(names, models.items()):
            op = g.get_operation_by_name(name)
            inp = next(i for i in op.inputs if 'sigmoid' not in i.name.lower())
            feed = {inp: x.transpose(0, 2, 3, 1)}
            for o in g.get_operations():
                if o.type in ('Placeholder', 'PlaceholderWithDefault') and o.outputs[0].dtype == tf.bool: feed[o.outputs[0]] = False
            ref = s.run(op.outputs[0], feed).transpose(0, 3, 1, 2)
            got = ort.InferenceSession(m.SerializeToString()).run(None, {'mag': x})[0]
            snr = 10 * np.log10((ref ** 2).sum() / ((ref - got) ** 2).sum())
            print(f'  {stem:14s} matches the original to {snr:6.1f} dB')


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    out = args[2]; os.makedirs(out, exist_ok=True); info = {}
    rng = np.random.default_rng(1)
    for folder, name in ((args[0], '2stems'), (args[1], '4stems')):
        v = variables(folder); act = 'LEAKY' if name == '2stems' else 'ELU'; models = {}
        for i, stem in enumerate(STEMS[name]):
            m = build(v, i, act); f = f'{name}-{stem}.onnx'; onnx.save(m, os.path.join(out, f)); models[stem] = m
            b = open(os.path.join(out, f), 'rb').read(); info[f] = {'bytes': len(b), 'sha256': hashlib.sha256(b).hexdigest()}
            print(f, len(b))
        if '--check' in sys.argv:
            x = np.abs(rng.normal(size=(1, 2, 512, 1024))).astype(np.float32) * np.exp(-np.arange(1024) / 200).astype(np.float32) * 40
            check(folder, {k: build(v, i, act, False) for i, k in enumerate(STEMS[name])}, x)
            print('  with 8-bit weights:'); check(folder, models, x)
    json.dump(info, open(os.path.join(out, 'models.json'), 'w'), indent=1)


main()
