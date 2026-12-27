// Original exercises. The offline coach uses text and the current problem's
// event log only. Never interpret a photo, stroke, learner's silence or PDF.
(function(root) {
  'use strict';

  const lessons = [
    {
      id:'sigmoid', title:'One weight at a time', subject:'Calculus', model:'sigmoid',
      prompt:'Differentiate p = σ(wᵀx + b) with respect to the column vector w. Hold x and b fixed.',
      questions:[
        'Write the input to the sigmoid as a sum. Which terms depend on the first weight?',
        'Let z be the input. Derive dp/dz from σ(z) = 1/(1 + exp(−z)).',
        'Find ∂p/∂wⱼ and assemble the gradient. Check its shape against w.',
        'Predict what happens to one component if its corresponding feature is zero.'
      ],
      transfer:'For q = σ(vᵀu + c) with v = (−2, 3)ᵀ and c = 0, find the gradient with respect to u at u = (0, 0)ᵀ.',
      cues:['Split the computation into a dot product and a sigmoid. Which input are you changing?',
        'If only wⱼ changes, which term of the dot product changes?',
        'Differentiate that single term while keeping its feature fixed. What multiplies the change in the weight?'],
      formula:'∂p/∂wⱼ = (dp/dz)(∂z/∂wⱼ). Here z is the input to the sigmoid and j selects one weight.',
      explain:'A weight changes the score first. The score then changes the probability. Multiplying those two local rates converts a change in weight into a change in probability.',
      steps:'Set z = Σᵢ wᵢxᵢ + b. Then p = (1 + exp(−z))⁻¹. The reciprocal and exp(−z) each contribute a minus sign, so dp/dz = exp(−z)/(1 + exp(−z))² = p(1−p).\nOnly wⱼxⱼ changes when wⱼ moves. Thus ∂z/∂wⱼ = xⱼ and ∂p/∂wⱼ = p(1−p)xⱼ.\nStack the components to get ∇w p = p(1−p)x. It has the same shape as w. If xⱼ vanishes, changing that weight leaves p fixed.'
    },
    {
      id:'cycles', title:'Roots and rhythms', subject:'Time series', model:'cycles',
      prompt:'An AR(2) has complex roots of modulus 1.25 and angles ±π/3. Does a disturbance grow or decay, and how long is a cycle? Identify the root convention first.',
      questions:[
        'Write the recurrence characteristic equation and lag polynomial for an AR(2). How are their nonzero roots related?',
        'A recurrence root has modulus 0.8 and angle π/3. Describe the envelope after three periods.',
        'Use the corresponding lag roots to explain the condition for a stable causal AR model.',
        'For a pure MA(2), what remains of a one-time innovation at horizon three?'
      ],
      transfer:'A stable candidate AR(2) has lag roots of modulus 2 and angles ±π/4. Find the per-period envelope multiplier and cycle length.',
      cues:['Which equation did you solve, the lag polynomial or the recurrence characteristic equation?',
        'Try yₜ = λᵗ in the recurrence. Which root multiplies the envelope each period?',
        'Count the number of angle increments needed for one full revolution.'],
      formula:'For a recurrence root r exp(iθ), the envelope scales by r each period. One revolution takes 2π/|θ| periods. A lag root z corresponds to λ = 1/z.',
      explain:'The angle controls the rotation per period. The recurrence modulus controls the amplitude. Switching to a lag polynomial takes the reciprocal of each root, so the radius test reverses.',
      steps:'For yₜ = a yₜ₋₁ + b yₜ₋₂ the recurrence equation is λ² − aλ − b = 0. The lag polynomial is 1 − az − bz² = 0. Substitute λ = 1/z to check the connection.\nFor recurrence roots the envelope grows by a factor of 1.25 each period. For lag roots it decays by a factor of 1/1.25 = 0.8. Stable causal AR dynamics require lag roots outside the unit circle.\nEither convention gives 2π/(π/3) = 6 periods per cycle. MA lag roots concern invertibility. In a pure MA(2), an innovation has zero effect beyond horizon two.'
    },
    {
      id:'philosophy', title:'What would count against it?', subject:'Philosophy',
      prompt:'“Every useful belief is true. This belief is useful. Therefore it is true.” Distinguish validity from soundness and challenge one premise.',
      questions:[
        'Separate the premises and conclusion in the argument about useful beliefs.',
        'Assume both premises hold. Can the conclusion be false?',
        'Invent a belief that helps someone despite being false. Explain which premise it challenges.'
      ],
      transfer:'“Every popular rule is fair. This rule is popular. Therefore it is fair.” Assess validity and give a possible counterexample to the general premise.',
      cues:['Which sentence states the conclusion?',
        'Grant both premises for a moment. Can the conclusion still be false?',
        'Think of a useful simplification that fails as a literal description. Which premise would it challenge?'],
      formula:'Validity asks whether true premises force the conclusion. Soundness also requires those premises to be true.',
      explain:'The inference can work even if a premise fails. To challenge a universal premise, look for one case that satisfies its condition but lacks the property it promises.',
      steps:'The premises are that every useful belief is true and that this belief is useful. The conclusion is that this belief is true. If both premises hold, applying the first to the second forces the conclusion, so the argument is valid.\nImagine a runner who falsely believes the finish line is closer than it is. The belief helps them finish. If usefulness includes that benefit, this case defeats the first premise and the argument is unsound under that reading.'
    },
    {
      id:'biology', title:'Follow a drop of blood', subject:'Biology',
      prompt:'Trace blood from the right ventricle through the lungs to the left atrium. Explain how vessel direction and oxygen content differ.',
      questions:[
        'Which chamber pumps blood toward the lungs?',
        'Label the vessels entering and leaving the lung capillaries. Mark the direction of flow.',
        'Describe how oxygen content changes across the lungs. What determines whether a vessel is an artery?'
      ],
      transfer:'Start in the left ventricle. Trace the route through a body muscle and back to the right atrium, identifying the major vessel types.',
      cues:['Where does blood go immediately after it leaves the right ventricle?',
        'Name the vessels carrying blood away from the heart before considering oxygen.',
        'Picture the capillaries around an air sac. Which gas enters the blood there?'],
      formula:'Arteries carry blood away from the heart. Veins return it toward the heart.',
      explain:'Direction gives the vessel its name. Gas exchange in the lung capillaries changes the oxygen content while blood travels from one side of the heart to the other.',
      steps:'The right ventricle pumps oxygen-poor blood through the pulmonary valve into the pulmonary trunk and pulmonary arteries. In lung capillaries, oxygen passes from the air sacs into the blood. Pulmonary veins return the oxygen-rich blood to the left atrium. Trace the arrows to check each vessel name.'
    },
    {
      id:'stats', title:'What does a slope measure?', subject:'Statistics',
      prompt:'A fitted line predicts commuting time in minutes from distance in km, ŷ = 6 + 2.5x. Compare trips of 2 km and 5 km. Interpret the difference and its limits.',
      questions:[
        'Give the units of the intercept and slope.',
        'Calculate the fitted times for trips of 2 km and 5 km. What cancels when you subtract?',
        'Explain why a fitted difference alone cannot establish causality.'
      ],
      transfer:'A fitted cost in dollars is ŷ = 4 + 1.2x for x kilometers. Compare the predictions for 3 km and 8 km, with units.',
      cues:['Which quantity changes between these trips?',
        'Write each fitted value before subtracting. Which term cancels?',
        'Track the distance units as they multiply the slope. What units remain?'],
      formula:'Δŷ = slope × Δx for a straight line. Δx measures the change in the predictor.',
      explain:'The same intercept appears in each prediction and cancels when you subtract. Each extra kilometer contributes the slope in predicted minutes.',
      steps:'At 2 km the prediction is 6 + 2.5 × 2 = 11 minutes. At 5 km it is 6 + 2.5 × 5 = 18.5 minutes. The longer trip has a predicted increase of 7.5 minutes. Check with 2.5 minutes/km × 3 km. The fitted association alone cannot rule out different traffic or routes.'
    },
    {
      id:'programming', title:'Which index is missing?', subject:'Programming',
      prompt:'In Python, total starts at zero. The loop “for i in range(1, len(xs)): total += xs[i]” should sum every item. Trace xs = [4, 1, 3] and repair the loop.',
      questions:[
        'List each index visited by range(1, len(xs)) when xs has three elements.',
        'Record the total after each iteration for [4, 1, 3]. Which item is missing?',
        'Repair the loop and predict its result for [] and [4].'
      ],
      transfer:'A Python loop uses range(len(xs) - 1) to visit every index. Trace xs = [2, 9], diagnose the boundary and repair it.',
      cues:['What is the first index visited by the loop?',
        'Write each visited index beside its value. Which index is absent?',
        'Try a list containing one nonzero item. What total should it produce?'],
      formula:'range(start, stop) includes start and excludes stop when counting upward by one.',
      explain:'A Python list starts at index zero. The range decides which positions the loop visits before any addition takes place.',
      steps:'For three items the original loop visits indices 1 and 2. It adds 1 and 3 for a total of 4 and skips xs[0]. Use “for i in range(len(xs)): total += xs[i]” or “for value in xs: total += value”. Start with total = 0. The repaired loop gives 8 on this list, 0 on [] and 4 on [4].'
    },
    {
      id:'trig', title:'Choose the sides', subject:'Trigonometry',
      prompt:'A right triangle has legs 3 and 4. Let θ be the angle opposite the side of length 3. Find sin θ and cos θ.',
      questions:[
        'Sketch the triangle and mark the right angle and θ. Label the opposite and adjacent legs.',
        'Derive the length of the hypotenuse.',
        'Find sine and cosine, then check the sum of their squares.'
      ],
      transfer:'A right triangle has legs 5 and 12. Find the sine and cosine of the angle opposite the longer leg.',
      cues:['Which side faces the right angle?',
        'Use the squares of the two leg lengths to find the hypotenuse.',
        'Looking from θ, which leg lies across from you?'],
      formula:'sin θ = opposite / hypotenuse. cos θ = adjacent leg / hypotenuse.',
      explain:'Sine measures the opposite leg as a fraction of the hypotenuse. Similar triangles have the same ratios, so scaling the drawing preserves them.',
      steps:'The hypotenuse is √(3² + 4²) = 5. The leg opposite θ has length 3 and the adjacent leg has length 4. Thus sin θ = 3/5 and cos θ = 4/5. Check that (3/5)² + (4/5)² = 1.'
    },
    {
      id:'projection', title:'The shortest distance', subject:'Linear algebra', model:'projection',
      prompt:'Which point on the horizontal axis is closest to P = (3, 4)?',
      questions:[
        'Place a moving point Q = (t, 0) on the horizontal axis and draw the segment PQ.',
        'Express the squared distance as a function of t. Locate its minimum.',
        'State the residual vector, its length and its squared length separately.'
      ],
      transfer:'Find the point on the vertical axis closest to (−5, 2). Give the residual vector from the closest point to the original point and its squared length.',
      cues:['Which coordinate can a point on the horizontal axis change?',
        'Draw the horizontal and vertical gaps from the moving point to P. Which gap is fixed?',
        'A square cannot be negative. When can the variable gap vanish?'],
      formula:'‖P − Q‖² = (P₁ − Q₁)² + (P₂ − Q₂)². Each square measures a coordinate gap.',
      explain:'The vertical gap is fixed on the horizontal axis. Any horizontal displacement contributes a nonnegative square to the squared distance.',
      steps:'Let Q = (t, 0). The squared distance is (3 − t)² + 16. Its first term is smallest at t = 3, so Q = (3, 0). The residual P − Q is (0, 4), its length is 4 and its squared length is 16. The residual is perpendicular to the horizontal axis.'
    }
  ];

  // One comparison and cue for each authored item. A lesson ID alone is
  // insufficient to match a key, including after a backup is restored.
  const items={
    sigmoid:[
      ['Which summand contains w₁?', 'Hold the features and bias fixed. Only a term containing the chosen weight can vary.', 'Expand z = b + w₁x₁ + w₂x₂ + … . Only w₁x₁ depends on w₁.',/^(?:w1x1|w₁x₁|w_1\*?x_1)$/i],
      ['Where do the two minus signs appear?', 'Differentiate the reciprocal, then the exponential inside it. Keep z as the variable for this step.', 'Write p = (1 + exp(−z))⁻¹. Differentiating gives −(1 + exp(−z))⁻²(−exp(−z)) = p(1−p).',/^(?:dp\/dz\s*=\s*)?(?:p\(1[-−]p\)|p[-−]p(?:²|\^2)|p minus p squared)$/i],
      ['What changes in the score if you move just wⱼ?', 'Take the derivative with respect to one weight first. Each weight gives one entry of a column.', 'Since ∂z/∂wⱼ = xⱼ, the chain rule gives ∂p/∂wⱼ = p(1−p)xⱼ. Stacking gives ∇w p = p(1−p)x, the same column shape as w.'],
      ['What does changing wⱼ do to the score when xⱼ is zero?', 'A zero feature removes the influence of its weight, even if the sigmoid is steep there.', 'The factor xⱼ multiplies the outer rate. If xⱼ = 0, that component is zero.',/^(0|zero)$/i]
    ],
    cycles:[
      ['What equation follows from trying yₜ = λᵗ?', 'A backward shift divides this trial solution by λ. Compare that operation to the lag operator.', 'The equations are λ² − aλ − b = 0 and 1 − az − bz² = 0. Dividing by λ² identifies z = 1/λ for nonzero roots.'],
      ['How many factors of 0.8 accumulate in three periods?', 'Use the recurrence modulus once per period. The angle rotates the phase separately.', 'The envelope is 0.8³ = 0.512 of its initial size. The phase has also advanced by π.',/^0?\.512$/],
      ['Which side of the unit circle contains the reciprocals of decaying recurrence roots?', 'A decaying motion requires a multiplier below one in magnitude. Inverting it reverses the inequality.', 'A recurrence radius of 0.8 means lag radius 1.25. For a stable causal AR model every lag root must lie outside the unit circle.'],
      ['What is the latest lag of an innovation in MA(2)?', 'Write out the three innovations that appear in the output at horizon three and compare their dates with the original shock.', 'At t + 3 the innovations come from t + 3, t + 2 and t + 1. The innovation at t has zero remaining effect.',/^(0|zero|nothing|no effect)$/i]
    ],
    philosophy:[
      ['What claim does the word “therefore” introduce?', 'The premises supply a general rule and a particular case. The conclusion applies that rule to the case.', 'The premises say every useful belief is true and this belief is useful. The conclusion is that this belief is true.'],
      ['Can one case satisfy the rule and its condition but escape the conclusion?', 'Validity tests whether the conclusion follows when both premises are assumed true.', 'No. Assuming every useful belief is true and this one is useful forces it to be true. This establishes validity only.'],
      ['What useful simplification could be literally false?', 'Look for a single belief that has the property named in the premise but lacks the property it promises.', 'A runner may falsely believe the finish line is closer and keep going as a result. If that counts as useful, the first premise fails.']
    ],
    biology:[
      ['Which ventricle starts the pulmonary circuit?', 'The pulmonary circuit sends blood from the heart to the lungs. Follow the outflow into the pulmonary trunk.', 'The right ventricle pumps through the pulmonary valve into the pulmonary trunk and arteries.',/^(?:the )?right ventricle$/i],
      ['Which route takes blood away from the heart?', 'Trace the direction of flow first. Oxygen content can change along that route.', 'Pulmonary arteries branch into arterioles leading to lung capillaries. Venules drain to pulmonary veins and then the left atrium.'],
      ['Which gas moves into the blood at the air sacs?', 'Exchange changes oxygen content at the capillaries. Vessel names depend on direction relative to the heart.', 'Blood gains oxygen in the lungs. Arteries carry blood away from the heart, including the relatively oxygen-poor blood in the pulmonary arteries.']
    ],
    stats:[
      ['What units must both terms have after multiplying the slope by km?', 'Both terms must add to a predicted time. The slope carries a unit of distance in its denominator.', 'The intercept is 6 minutes. The slope is 2.5 minutes per km. Multiplication by km leaves minutes.'],
      ['Which term is identical at both distances?', 'Substitute both distances into the same line and subtract the shorter trip prediction from the longer one.', 'At 2 km the fitted time is 11 minutes. At 5 km it is 18.5 minutes. The 6-minute intercept cancels, leaving 7.5 minutes.'],
      ['What could differ between these routes besides distance?', 'The fitted slope summarizes a relationship. Other variables can move with distance and also affect time.', 'Traffic may differ on long and short routes. Without a design or assumptions ruling out confounding, this comparison alone cannot identify a causal effect.']
    ],
    programming:[
      ['Does range include its upper endpoint?', 'Trace the initial index and stop before the length.', 'range(1, 3) visits 1 and 2. Index 0 is absent.',/^(?:1,\s*2|\[1,\s*2\]|one and two)$/i],
      ['Which value does xs[1] contribute on the first iteration?', 'Track the accumulator beginning at zero. Compare each visited index with its value.', 'The first iteration adds 1. The second adds 3, for a running total of 4. The missing item is xs[0], whose value is 4.'],
      ['What should the first visited index be for a one-item list?', 'A loop over all indices must include the first one and still stop before the length.', 'Use for i in range(len(xs)) and add xs[i] each time. An empty list leaves zero. For [4], the single addition gives 4.']
    ],
    trig:[
      ['Which leg does not touch θ?', 'Locate the right angle and set its opposite side aside. The two remaining sides are the legs.', 'The leg of length 3 is opposite θ. The leg of length 4 touches θ and is adjacent.'],
      ['Which two squares add to the square of the longest side?', 'The hypotenuse faces the right angle. Take the positive square root after adding the leg squares.', 'The squared length is 3² + 4² = 25. Its positive square root is 5.',/^(?:5|five)$/i],
      ['Which length is in the denominator of both ratios?', 'Use opposite over hypotenuse for sine and adjacent over hypotenuse for cosine. Square each ratio before adding.', 'Sine is 3/5 and cosine is 4/5. Their squared sum is (9 + 16)/25 = 1.']
    ],
    projection:[
      ['Which coordinate of Q can move along the axis?', 'Keep Q on the horizontal axis while moving it past the point directly below P.', 'Mark P at (3, 4) and Q at (t, 0). The vector from Q to P has components 3 − t and 4.'],
      ['Which gap can be made zero by sliding Q?', 'Squared distance adds the squares of the horizontal and vertical gaps. One gap is fixed.', 'The squared distance is (3 − t)² + 16. The square is minimized at t = 3, giving Q = (3, 0).'],
      ['Which of the three quantities has a direction?', 'Subtract the closest point from P first. The length and squared length are two different scalars.', 'Subtract (3, 0) from (3, 4) to get the residual (0, 4). Its length is 4 and its squared length is 16.']
    ]
  };
  // A transfer prompt has its own variables and comparison key. Reuse the
  // teaching sequence, never the answer to its parent exercise.
  const transfers={
    sigmoid:[
      'At the given u, what number goes into the sigmoid?',
      'At zero input, the sigmoid is halfway up its curve. Its slope there multiplies the fixed vector v.',
      'At u = (0, 0)ᵀ and c = 0, the input is 0. Then q = 1/2 and q(1−q) = 1/4. The gradient of the input with respect to u is v. Multiply v by 1/4 to get (−1/2, 3/4)ᵀ.'
    ],
    cycles:[
      'Which roots govern the multiplier in the recurrence?',
      'The recurrence root is the reciprocal of the lag root. Count how many equal angular steps make a full turn.',
      'The reciprocal of a lag root of modulus 2 has modulus 1/2. The envelope halves each period. The angle changes sign under reciprocation but keeps magnitude π/4. The cycle takes 2π ÷ (π/4) = 8 periods.'
    ],
    philosophy:[
      'If both premises hold, could the rule still be unfair?',
      'Keep the inference fixed. Then imagine a majority approving a rule that puts a burden on a minority.',
      'The inference is valid. The universal premise applies directly to this popular rule. But a popular rule excluding a minority from equal access could be unfair. That would refute the universal premise and undermine soundness.'
    ],
    biology:[
      'Which large artery receives blood leaving the left ventricle?',
      'Follow blood away from the heart to the tiny vessels where oxygen reaches muscle, then follow the return vessels.',
      'Left ventricle → aorta → systemic arteries → arterioles → muscle capillaries → venules → systemic veins → vena cava → right atrium. Oxygen moves from the capillaries into the muscle.'
    ],
    stats:[
      'How far apart are the two distances in kilometers?',
      'Each trip has the same fixed cost. For the difference, multiply the additional distance by the dollars per kilometer.',
      'At 3 km the prediction is $4 + $1.20 × 3 = $7.60. At 8 km it is $4 + $1.20 × 8 = $13.60. The longer trip costs $6 more in the fitted model.'
    ],
    programming:[
      'For two elements, what stop value reaches range?',
      'List the two valid indices. The stop passed to range is the first value the loop skips.',
      'The length is 2, so range(len(xs) - 1) is range(1). It visits index 0 and misses index 1. Use range(len(xs)) to visit indices 0 and 1 and read 2 and 9.'
    ],
    trig:[
      'Which side faces the angle you were given?',
      'Use the Pythagorean theorem for the common denominator. The longer leg is opposite this angle.',
      'The hypotenuse is √(5² + 12²) = 13. The opposite leg has length 12 and the adjacent leg has length 5. So sine is 12/13 and cosine is 5/13.'
    ],
    projection:[
      'Which coordinate is fixed for every point on the vertical axis?',
      'Move vertically until the vertical gap vanishes. Subtract the closest point from the original point to find the directed residual.',
      'A candidate on the axis is (0, t). Squared distance is 25 + (2 − t)², minimized at t = 2. The point is (0, 2), the residual is (−5, 0), and its squared length is 25.'
    ]
  };
  function transferFor(prompt){
    const lesson=lessons.find(l=>l.transfer===prompt);
    if(!lesson)return null;
    const [question,mechanism,steps]=transfers[lesson.id];
    return {id:lesson.id,subject:lesson.subject,question,mechanism,steps};
  }
  function transferReply(problem,action,draft=''){
    const guide=transferFor(problem.prompt);
    if(!guide)return null;
    if(action==='steps')return {title:'Worked example',body:guide.steps};
    const ambiguous=uncertainty(draft);
    if(ambiguous)return ambiguous;
    if(action==='check'||/\b(handwriting|what I wrote|my ink)\b/i.test(draft))
      return clarify('I can’t verify that step offline. '+guide.question);
    if(action==='ask'&&/\b(answer|full solution|solve it)\b/i.test(draft))
      return clarify('Open Show solution when you’re ready for the worked example.');
    const prior=problem.events.some(e=>['hint','reply','judgment'].includes(e.kind));
    if(prior||['formula','explain'].includes(action)||/^(?:why|explain|how does)\b/i.test(draft))
      return {title:'Mechanism',body:guide.mechanism};
    return cue(guide.question);
  }

  function itemFor(problem) {
    const lesson=lessons.find(l=>l.id===problem.lessonID);
    const i=problem.sheetIndex;
    if(!lesson||!Number.isInteger(i)||i<0||i>=lesson.questions.length||
       lesson.questions[i]!==problem.prompt||problem.sheetContext!==lesson.prompt)return null;
    return {lesson, index:i, guide:items[lesson.id][i]};
  }
  function itemReply(problem,action,draft=''){
    const match=itemFor(problem);
    if(!match)return null;
    const {lesson,index,guide:[question,mechanism,solution,exact]}=match;
    const text=draft.trim().replace(/\.$/,'');
    if(action==='steps')return {title:'Worked example',body:solution};
    if(action==='explain'||action==='formula')return {title:'Mechanism',body:mechanism};
    const ambiguous=uncertainty(text);
    if(ambiguous)return ambiguous;
    if(/\b(?:my (?:drawing|ink|handwriting)|what I (?:wrote|drew))\b/i.test(text)||/^check (?:my|this) (?:step|work)$/i.test(text))
      return clarify('I can only check words offline. What step did you write?');
    if(lesson.id==='sigmoid' && index===2 && action!=='hint')
      return reply(lesson.id,action,text,problem.events);
    const help=problem.events.filter(e=>['hint','reply','judgment','solution'].includes(e.kind)).length;
    if(exact?.test(text)&&!help)return {title:'Step supported',body:'That matches this part. How did you get there?'};
    if(action==='check')return clarify('I can’t verify that step from these words. '+question);
    if(help||/^(?:why|how does|explain)\b/i.test(text))return {title:'Mechanism',body:mechanism};
    return cue(question);
  }

  const clarify = body => ({title:'Clarify',body});
  const cue = body => ({title:'Hint',body});
  function uncertainty(text) {
    if (/\b(?:plus or minus|minus or plus)\b/i.test(text) && /\b(?:could be|not sure|can[’']?t read|unsure)\b/i.test(text))
      return clarify('Is the sign on that line a plus or a minus?');
    if (/\b(?:illegible|ambiguous|unclear|unreadable|smudged|blurry)\b/i.test(text))
      return clarify(/subscript/i.test(text) ? 'Which subscript did you intend on that line?' : 'Can you type the unclear symbol and the terms on each side of it?');
    if (/\b(?:missing|absent|not (?:attached|available|visible|uploaded)|can[’']?t see)\b/i.test(text) && /\b(?:slide|guide|file|handout|page|source)\b/i.test(text))
      return clarify('I can’t verify that source. Which line or equation should we use?');
    if (/\b(?:key|solution|source)\b/i.test(text) && /\b(?:disagrees?|differs?|conflicts?|contradicts?)\b/i.test(text))
      return clarify('Which line of the key differs from your work?');
    return null;
  }

  // Match a narrow set of complete text expressions. For example, matching a
  // positive substring inside a negative expression would give a false verdict.
  const stackQuestion='How do you combine that feature with the outer rate, then stack the components?';
  const vectorQuestion='How would you stack all the components?';
  function sigmoid(text, lesson, supported) {
    // A few literal spoken phrases have unambiguous scopes. Ask about missing
    // parentheses instead of assigning precedence to casual dictation.
    const words=text.toLowerCase().replace(/\.$/,'').replaceAll(/\b([wx]) (?:sub|subscript) (?:j|jay)\b/g,'$1j');
    if(/^p times (?:one|1) minus p$/.test(words))
      return clarify('Which terms are inside the parentheses after the first p?');
    const expression=words.replaceAll(' times ','*').replace('p minus p squared','p-p^2')
      .replace(/\s+/g,'').replaceAll('−','-').replaceAll('ⱼ','j')
      .replaceAll('²','^2').replace(/([xw])_j/g,'$1j').replace(/([p)xj])[·*](?=[px(])/g,'$1');
    const outer=['p(1-p)','(1-p)p','p-p^2','p-pp'];
    const parts=expression.split('=');
    if(parts.length>2 || !parts[0])return null;
    const lhs=parts.length===2?parts[0]:'', rhs=parts.at(-1);
    if((!lhs || ['dp/dz','∂p/∂z','dp/dwj','∂p/∂wj','∇wp'].includes(lhs)) && outer.includes(rhs))
      return cue('That is the sigmoid’s rate with respect to its input. '+lesson.cues[1]);
    if((!lhs || ['dp/dz','∂p/∂z'].includes(lhs)) && ['-p(1-p)','p(p-1)','p^2-p'].includes(rhs))
      return cue('Track the two minus signs from the reciprocal and the negative exponent. What sign remains for the outer derivative?');
    if(!lhs && ['wjxj','xjwj'].includes(rhs))return cue(lesson.cues[2]);
    if((!lhs || ['dz/dwj','∂z/∂wj'].includes(lhs)) && rhs==='xj')
      return cue(stackQuestion);
    for (const feature of ['xj','x']) {
      if(lhs && !(feature==='xj'?['dp/dwj','∂p/∂wj']:['∇wp','gradwp','dp/dw']).includes(lhs))continue;
      const factors=['p(1-p)','(1-p)p','(p-p^2)','(p-pp)'];
      if(factors.some(f=>rhs===f+feature || rhs===feature+f) || rhs==='p'+feature+'(1-p)')
        return feature==='xj' ? supported('That matches one partial derivative. '+vectorQuestion,stackQuestion)
          : supported('That matches the column gradient. What happens to a component when its feature is zero?',stackQuestion,vectorQuestion);
      if(['-p(1-p)'+feature,'p(p-1)'+feature].includes(rhs))
        return cue('Separate the sign of the outer derivative from the sign of the feature. How many minus signs come from differentiating the sigmoid?');
    }
    return null;
  }

  const movingAverage=/\b(?:ma\d*|moving[- ]average)\b/i;
  const unresolved=/\b(?:not|no|never|neither|unsure|uncertain|maybe|either|without|(?:did|do|does|is|was|were|are|have|has|had|ca|could|would|should)n['’]?t)\b/i;
  const multiplierQuestion={
    lag:'What is the envelope multiplier for the next period?',
    recurrence:'Where does its modulus sit relative to one?'
  };
  const periodQuestion='How many rotations of π/3 make one full turn?';
  const growthQuestion='What does the root convention imply for growth or decay?';

  // null means no convention mentioned. An empty string explicitly clears an
  // earlier choice, including when the learner switches from AR to MA.
  function convention(text) {
    if(movingAverage.test(text) || unresolved.test(text))return '';
    const lag=/\b(?:lag|backshift)\b/i.test(text), recurrence=/\b(?:recurrence|characteristic)\b/i.test(text);
    if(!lag && !recurrence)return null;
    if(lag===recurrence || text.includes('?'))return '';
    return lag?'lag':'recurrence';
  }

  function cycles(text, lesson, events, supported, last) {
    if(unresolved.test(text))return clarify(lesson.cues[0]);
    if(movingAverage.test(text))
      return cue('MA lag roots concern invertibility. In a pure MA(2), which innovation terms are still present after three periods?');
    const current=convention(text);
    let mode=current;
    for(let i=events.length-1;mode===null && i>=0;i--){
      const e=events[i];
      if(['attempt','question','correction','reviewAttempt','explanation'].includes(e.kind))
        mode=convention(String(e.text||''));
    }
    if(!mode)return clarify(lesson.cues[0]);
    const lag=mode==='lag';
    if(current===null && last.endsWith(periodQuestion)){
      if(/^(?:6|six)(?: periods?)?$/.test(text))
        return supported('Six periods matches the angle. '+growthQuestion,periodQuestion);
      return cue('Count angle increments of π/3. '+periodQuestion);
    }
    if(current===null && last.endsWith(growthQuestion)){
      if(lag ? /^decays?$/.test(text) : /^(?:growth|grows?)$/.test(text))
        return supported(lag?'The multiplier is below one, so the envelope shrinks. Which part fixes the cycle length?':
          'The multiplier exceeds one, so the envelope grows. Which part fixes the cycle length?',growthQuestion);
      return cue('Compare the per-period multiplier with one. '+growthQuestion);
    }
    if(last.endsWith(multiplierQuestion[mode]) &&
        (lag ? /^(?:0?\.8|1\s*\/\s*1\.25)$/.test(text) : text==='1.25'))
      return supported('That multiplier fits the '+mode+' convention. '+periodQuestion,multiplierQuestion[mode]);
    return cue((lag?'A lag root is the reciprocal of a recurrence root. ':
      'A recurrence root multiplies the motion once per period. ')+multiplierQuestion[mode]);
  }

  function reply(lessonID, action, draft='', events=[]) {
    const lesson=lessons.find(l=>l.id===lessonID);
    if(!lesson||!['ask','check','hint','formula','explain','steps'].includes(action))return null;
    const text=String(draft??'').trim();
    const past=events.filter(e=>['hint','reply','judgment','solution','visualHelp'].includes(e.kind));
    if(action==='steps')return {title:'Worked example',body:lesson.steps};
    if(action==='formula')return {title:'Relationship',body:lesson.formula};
    if(action==='explain')return {title:'Mechanism',body:lesson.explain};
    if(action==='ask' && /^(?:wait|one moment|let me think|thinking|hold on|pause)[.!… ]*$/i.test(text))return null;
    const uncertain=uncertainty(text);
    if(uncertain)return uncertain;
    if(/\b(?:my (?:drawing|ink|handwriting)|the (?:slide|handout|file|image)|what i (?:wrote|drew))\b/i.test(text)
       || (!text && action==='check') || /^check (?:this|my)(?: step| work)?[.!?]?$/i.test(text))
      return clarify('The offline coach can only check text from this example. What is the exact step you want to check?');
    // No step can be approved just because the learner repeated a number that
    // answered an earlier question. The event log stores verbatim tutor text.
    const last=past.findLast(e=>e.kind!=='visualHelp')?.text?.trim()||'';
    const supported=(body,...after)=>{
      if(last && !after.some(q=>last.endsWith(q)))
        return clarify('What quantity or step does that response describe?');
      return {title:past.length?'Compare with example':'Step supported',body};
    };
    if(/[0-9)ⱼ²]\s*!|(?:^|[_\s)])(?:x|xj|p|j)\s*!/i.test(text))
      return clarify('Does the exclamation mark mean factorial here?');
    const lower=text.toLowerCase().replace(/\.$/,'');
    if(lessonID==='sigmoid'){
      const result=sigmoid(text,lesson,supported);
      if(result)return result;
    }
    if(lessonID==='cycles' && (action==='check'||convention(lower)!==null||
       /\b(?:roots?|ar|ar2|decays?|growth|grows?|periods?)\b/.test(lower)||/^(?:[0-9. /]+|six)$/.test(lower)))
      return cycles(lower,lesson,events,supported,last);
    if(lessonID==='trig'){
      const legQuestion='Which leg faces θ?';
      if(last.endsWith(legQuestion) || last.endsWith(lesson.cues[2])){
        if(/^(?:3|three)$/.test(lower))
          return supported('Three is the opposite leg. How would you form the sine ratio?',legQuestion,lesson.cues[2]);
        return clarify('Choose between the two shorter sides. '+legQuestion);
      }
      if(/^(?:hypotenuse\s*=\s*)?(?:5|five)$/.test(lower))
        return supported('Five fits the hypotenuse. '+legQuestion,lesson.cues[1]);
    }
    if(lessonID==='programming' && /^(?:1,\s*2|\[1,\s*2\]|one and two)$/.test(lower))
      return supported('Those are the visited indices. Which item did the loop skip?');
    if(lessonID==='stats' && /^(?:7\.5|seven point five) (?:min|minutes?)$/.test(lower))
      return supported('That matches the predicted increase. What other factor might affect commute times?');
    if(lessonID==='biology' && /^(?:the )?pulmonary (?:trunk|artery|arteries)$/.test(lower))
      return supported('That is on the outward route. Where does oxygen enter the blood?',lesson.cues[0]);
    if(lessonID==='projection' && /^\(3,\s*0\)$/.test(text))
      return supported('That point is the foot of the perpendicular. Which vector points from there to P?');
    if(lessonID==='philosophy' && /^(?:valid|the argument is valid)[.!]?$/i.test(text))
      return cue('Which premise would a useful but false belief challenge?');
    if(action==='check')
      return clarify('I can’t verify that wording with the offline key. '+lesson.cues[0]);
    if(action==='ask' && /^(why|how does|what (?:does|is) )/i.test(text))return {title:'Mechanism',body:lesson.explain};
    if(action==='ask' && /\b(?:give me the answer|full solution|solve it)\b/i.test(text))
      return clarify('Do you want the worked example? Choose Show solution to reveal it.');
    const level=Math.min(past.length,lesson.cues.length);
    if(level===lesson.cues.length)return {title:'Mechanism',body:lesson.explain};
    return cue(lesson.cues[level]);
  }

  for(const lesson of lessons){
    Object.freeze(lesson.questions);
    Object.freeze(lesson.cues);
    Object.freeze(lesson);
  }
  const coach=Object.freeze({lessons:Object.freeze(lessons),reply,uncertainty,itemFor,itemReply,transferFor,transferReply});
  if(typeof module!=='undefined' && module.exports)module.exports=coach;
  else root.NoesisCoach=coach;
})(globalThis);
