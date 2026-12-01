// Match against the as-published forecast, not a post-exam export.
export const forecastCommit = '4c70126';
export const topicCut = 12;
export const resultsPath = '/PCCST503/results/';
export const examName = 'November 2026 KTU Machine Learning exam (PCCST503)';
export const maxMarks = 60;
export const paperLinks = ['/pdf/PCCST503-set1.pdf', '/pdf/PCCST503-set2.pdf'];

type Match = { refs: string; related?: true };
type Question = {
  id: string;
  marks: number;
  prompt: string;
  topic?: Match;
  sets?: Match;
  evidence: string;
};

export const questions: Question[] = [
  { id: '1', marks: 3, prompt: 'Choose a learning approach for a partly labelled diabetes dataset.', topic: { refs: '#8' }, sets: { refs: 'Set 2 Q2', related: true }, evidence: 'The topic explains semi-supervised learning. The set asks about supervised learning only.' },
  { id: '2', marks: 3, prompt: 'Compare model parameters and hyperparameters, with examples and how they are determined.', topic: { refs: '#3', related: true }, sets: { refs: 'Set 2 Q3', related: true }, evidence: 'Parameter estimation and the role of validation appear separately. Neither source asks for the full distinction. Ranked topic #24 directly addresses it, below the cut.' },
  { id: '3', marks: 3, prompt: 'Diagnose high training and test error, and suggest remedies.', sets: { refs: 'Set 2 Q4, Q15', related: true }, evidence: 'The set practises diagnosing overfitting and defining bias–variance, rather than fixing underfitting. Topics #16 and #23 are below the cut.' },
  { id: '4', marks: 3, prompt: 'Explain how ROC and AUC evaluate a classifier.', topic: { refs: '#2' }, sets: { refs: 'Set 2 Q11', related: true }, evidence: 'The topic covers both ROC and AUC. The set discusses ROC under class imbalance but does not ask about AUC.' },
  { id: '5', marks: 3, prompt: 'Explain the SVM kernel trick and implicit feature mapping.', topic: { refs: '#10' }, sets: { refs: 'Set 1 Q13b' }, evidence: 'The kernel-trick explanation is directly covered in both sources.' },
  { id: '6', marks: 3, prompt: 'Draw a single-layer perceptron and compute its binary-step output.', sets: { refs: 'Set 2 Q6' }, evidence: 'Checking the AND perceptron practises the same weighted sum, bias and binary step. Topic #19 is below the cut.' },
  { id: '7', marks: 3, prompt: 'Compare expected training and test errors for high-bias and high-variance models.', sets: { refs: 'Set 2 Q15', related: true }, evidence: 'The set asks for the decomposition, without the comparison of training and test errors. Topic #23 is below the cut.' },
  { id: '8', marks: 3, prompt: 'Identify bagging and boosting from bootstrap and sequential training scenarios.', sets: { refs: 'Set 1 Q7; Set 2 Q8', related: true }, evidence: 'The sets cover majority voting and boosting but do not ask how bagging uses bootstrap samples. Topic #14 is below the cut.' },
  { id: '9a', marks: 5, prompt: 'Derive the MLE of an exponential failure rate from observed intervals.', topic: { refs: '#3' }, sets: { refs: 'Set 1 Q4; Set 2 Q9', related: true }, evidence: 'The ranked topic includes an exponential MLE past question. The sets use Gaussian regression and a uniform endpoint, without practising the exponential likelihood.' },
  { id: '9b', marks: 4, prompt: 'Explain MAP, the prior and likelihood, and contrast MAP with MLE.', topic: { refs: '#3' }, sets: { refs: 'Set 1 Q2, Q4' }, evidence: 'The coin and Gaussian-prior exercises apply the prior and likelihood and compare MLE with MAP.' },
  { id: '10a', marks: 5, prompt: 'Run two batch gradient-descent updates for linear regression, reporting predictions, MSE and gradients.', topic: { refs: '#12' }, sets: { refs: 'Set 1 Q10' }, evidence: 'The same linear-regression batch update is practised from zero with the same learning rate. The exam repeats it for a second step.' },
  { id: '10b', marks: 4, prompt: 'Explain the normal equation and compare its strengths and limits with gradient descent.', topic: { refs: '#12', related: true }, sets: { refs: 'Set 1 Q10; Set 2 Q10' }, evidence: 'Set 1 derives the equation; Set 2 compares when to use the two methods. Its dedicated ranked topic, #20, is below the cut.' },
  { id: '11a', marks: 6, prompt: 'Calculate information gain for each attribute and choose the ID3 root.', topic: { refs: '#5' }, sets: { refs: 'Set 1 Q11b', related: true }, evidence: 'The topic teaches the whole ID3 selection procedure. The set calculates gain for one supplied split only.' },
  { id: '11b', marks: 3, prompt: 'Calculate precision and recall and justify which to prioritise for disease screening.', topic: { refs: '#2' }, sets: { refs: 'Set 1 Q11a' }, evidence: 'The fraud exercise practises both metrics on a rare positive class and the trade-off when catching more positives.' },
  { id: '12a', marks: 5, prompt: 'Run two Euclidean K-means iterations, giving distances, assignments and new centroids.', topic: { refs: '#4' }, sets: { refs: 'Set 2 Q7', related: true }, evidence: 'The ranked topic includes two-iteration examples. The predicted question asks for strengths and weaknesses rather than a worked run. This appeared in the exam’s Module 2.' },
  { id: '12b', marks: 4, prompt: 'Use Naive Bayes with two words to classify an email as spam or not spam.', topic: { refs: '#9' }, sets: { refs: 'Set 1 Q12a' }, evidence: 'The predicted spam exercise uses two conditionally independent word likelihoods and the same posterior calculation.' },
  { id: '13a', marks: 5, prompt: 'Compute a sigmoid forward pass through a two-hidden-neuron network.', topic: { refs: '#7', related: true }, sets: { refs: 'Set 1 Q13a', related: true }, evidence: 'Backpropagation mentions the forward pass, and the set asks about network operation in general. Neither explicitly practises a numerical sigmoid pass. Topic #13 is below the cut.' },
  { id: '13b', marks: 4, prompt: 'Explain why a single-layer perceptron cannot learn XOR.', sets: { refs: 'Set 1 Q6' }, evidence: 'The predicted question explicitly asks to show the same XOR limitation. Topic #19 is below the cut.' },
  { id: '14a', marks: 5, prompt: 'Compute a quadratic kernel and verify its explicit feature map.', topic: { refs: '#10' }, sets: { refs: 'Set 1 Q13b; Set 2 Q13', related: true }, evidence: 'The ranked topic gives the polynomial formula and includes proving a squared dot product is a kernel. The sets ask for kernel types and a 1-D feature map separately.' },
  { id: '14b', marks: 4, prompt: 'Explain the maximum-margin hyperplane and its role in SVM classification.', topic: { refs: '#1' }, sets: { refs: 'Set 1 Q5; Set 2 Q5', related: true }, evidence: 'The ranked topic explains the classifier and margin. The sets practise hard vs. soft margins and margin width for a given plane.' },
  { id: '15a', marks: 6, prompt: 'Construct a single-linkage agglomerative dendrogram from a distance matrix.', topic: { refs: '#6' }, sets: { refs: 'Set 1 Q15b' }, evidence: 'The set explicitly practises a single-linkage dendrogram using pairwise distances.' },
  { id: '15b', marks: 3, prompt: 'Explain hierarchical clustering and compare agglomerative and divisive approaches.', topic: { refs: '#6' }, sets: { refs: 'Set 1 Q15a; Set 2 Q16', related: true }, evidence: 'The rank explains bottom-up and top-down clustering. The sets cover linkage or agglomerative clustering, without the divisive comparison.' },
  { id: '16a', marks: 6, prompt: 'Find PCA eigenvalues and eigenvectors from a covariance matrix, then compute explained variance.', topic: { refs: '#11' }, sets: { refs: 'Set 1 Q16a', related: true }, evidence: 'The topic teaches the covariance-to-components procedure. The set starts with eigenvalues already provided.' },
  { id: '16b', marks: 3, prompt: 'Explain 5-fold cross-validation for 100 samples, including sizes and why it helps.', sets: { refs: 'Set 1 Q16b', related: true }, evidence: 'The sample count and fold count recur. The set asks only for the number of models and training size, omitting the procedure and rationale. Topic #17 is below the cut.' },
];

export const methods = [
  { key: 'topics', label: 'Important topics only', short: 'Topics', detail: 'The first 12 of 26 ranked topics at the original study cut.' },
  { key: 'sets', label: 'Both predicted sets only', short: 'Sets 1 + 2', detail: 'Practice questions from either PDF, with no credit from the ranked topics.' },
  { key: 'combined', label: 'Topics + predicted sets', short: 'Combined', detail: 'Full matches from either source, counting each actual sub-question once.' },
] as const;

type Method = typeof methods[number]['key'];

export function coverage(question: Question, method: Method) {
  const matches = method === 'topics' ? [question.topic]
    : method === 'sets' ? [question.sets] : [question.topic, question.sets];
  if (matches.some((match) => match && !match.related)) return 'Full';
  if (matches.some(Boolean)) return 'Related';
  return 'Miss';
}

const partA = questions.filter((q) => Number(q.id) <= 8);
const partB = [[9, 10], [11, 12], [13, 14], [15, 16]].map((pair) =>
  pair.map((option) => questions.filter((q) => parseInt(q.id, 10) === option)),
);

export function score(method: Method) {
  const fullMarks = (rows: Question[]) => rows.reduce(
    (marks, q) => marks + (coverage(q, method) === 'Full' ? q.marks : 0), 0,
  );
  const compulsory = fullMarks(partA);
  const modules = partB.map((options) => Math.max(...options.map(fullMarks)));
  return { compulsory, modules, total: compulsory + modules.reduce((sum, marks) => sum + marks, 0) };
}

export const results = methods.map((method) => {
  const marks = score(method.key);
  return { ...method, ...marks, percent: Number((marks.total / maxMarks * 100).toFixed(1)) };
});
const [topics, sets, combined] = results;
export const resultsDescription = `${examName} coverage: top ${topicCut} topics ${topics.total}/${maxMarks} (${topics.percent}%), both predicted papers ${sets.total}/${maxMarks} (${sets.percent}%), combined ${combined.total}/${maxMarks} (${combined.percent}%).`;
