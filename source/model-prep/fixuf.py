import onnx
m=onnx.load('downloads/uf/rfb.onnx');n={t.name for t in m.graph.initializer};k=[i for i in m.graph.input if i.name not in n]
del m.graph.input[:];m.graph.input.extend(k);del m.graph.value_info[:];onnx.save(m,'work/uf.onnx')
u={x for n in m.graph.node for x in n.input};k=[t for t in m.graph.initializer if t.name in u];del m.graph.initializer[:];m.graph.initializer.extend(k);onnx.save(m,'work/uf.onnx')
