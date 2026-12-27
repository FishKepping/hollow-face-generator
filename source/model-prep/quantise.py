import onnxruntime as ort,onnx
from onnxruntime.quantization import quantize_dynamic,QuantType
from onnxruntime.quantization.preprocess import quant_pre_process
src='work/model_dq.onnx'
for lv,n in [(ort.GraphOptimizationLevel.ORT_ENABLE_BASIC,'basic'),(ort.GraphOptimizationLevel.ORT_ENABLE_EXTENDED,'ext')]:
    o=ort.SessionOptions(); o.graph_optimization_level=lv; o.optimized_model_filepath=f'work/bench/{n}.onnx'; o.log_severity_level=3
    ort.InferenceSession(src,o,providers=['CPUExecutionProvider'])
    m=onnx.load(f'work/bench/{n}.onnx'); import collections; print(n,len(m.graph.node),[(k,v) for k,v in collections.Counter(x.op_type for x in m.graph.node).most_common(30)])
quantize_dynamic('work/bench/basic.onnx','work/bench/int8.onnx',op_types_to_quantize=['MatMul'],per_channel=True,weight_type=QuantType.QInt8,extra_options={'MatMulConstBOnly':True})
